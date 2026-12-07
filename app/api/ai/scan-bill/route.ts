import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/services/auth.service";
import { extractBillData } from "@/services/bill-scan.service";
import {
  getOrganizationAiConfig,
  updateOrganizationAiSettings,
} from "@/services/organization.service";
import { sanitizeGeminiApiKey, resolveGeminiModel } from "@/utils/ai.utils";
import { testGeminiApiKeyAction } from "@/actions/ai-settings.actions";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/jpe",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
  "application/x-pdf",
  "application/octet-stream",
  "binary/octet-stream",
]);

function inferMimeFromFilename(name?: string | null): string {
  const lower = (name || "").toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".heic")) return "image/heic";
  if (lower.endsWith(".heif")) return "image/heif";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "";
}

/**
 * GET /api/ai/scan-bill
 * Returns active organization's Gemini AI configuration status over REST,
 * immune to Next.js Server Action hash mismatches across deployments.
 */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId || user.isActive === false) {
      return NextResponse.json(
        {
          success: false,
          isConfigured: false,
          model: "gemini-3.5-flash-lite",
          error: "Authentication required or account deactivated.",
        },
        { status: 401 }
      );
    }

    const config = await getOrganizationAiConfig(user.organizationId);
    const maskedKey = config.apiKey
      ? config.apiKey.length > 8
        ? `${config.apiKey.slice(0, 4)}...${config.apiKey.slice(-4)}`
        : "••••••••"
      : undefined;

    return NextResponse.json({
      success: true,
      isConfigured: config.isConfigured,
      model: config.model || "gemini-3.5-flash-lite",
      maskedKey,
    });
  } catch (error: any) {
    console.error("GET /api/ai/scan-bill unexpected exception:", error);
    return NextResponse.json(
      {
        success: false,
        isConfigured: false,
        model: "gemini-3.5-flash-lite",
        error: error?.message || "Failed to read AI configuration status.",
      },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/ai/scan-bill
 * Tests Gemini API key & model connectivity over REST.
 */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId || user.isActive === false) {
      return NextResponse.json(
        { success: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const res = await testGeminiApiKeyAction(
      typeof body?.apiKey === "string" ? body.apiKey : undefined,
      typeof body?.model === "string" && body.model.trim()
        ? body.model.trim()
        : "gemini-3.5-flash-lite"
    );

    return NextResponse.json(res, { status: res.success ? 200 : 400 });
  } catch (error: any) {
    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Connection test failed.",
      },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/ai/scan-bill
 * Saves organization Gemini API key & preferred model over REST.
 */
export async function PUT(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId || user.isActive === false) {
      return NextResponse.json(
        { success: false, message: "Unauthorized: No active organization session." },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const sanitizedModel = resolveGeminiModel(
      typeof body?.geminiModel === "string" ? body.geminiModel : undefined
    );
    const sanitizedKey = sanitizeGeminiApiKey(
      typeof body?.geminiApiKey === "string" ? body.geminiApiKey : undefined
    );

    await updateOrganizationAiSettings(user.organizationId, {
      geminiApiKey: sanitizedKey || undefined,
      geminiModel: sanitizedModel,
    });

    revalidatePath("/owner/settings");
    revalidatePath("/shop/purchases/new");

    return NextResponse.json({
      success: true,
      message: "AI settings saved successfully!",
      model: sanitizedModel,
    });
  } catch (error: any) {
    console.error("PUT /api/ai/scan-bill failed:", error);
    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Failed to save AI settings.",
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/ai/scan-bill
 * Dedicated, immutable REST endpoint for AI invoice scanning & OCR.
 * Supports multipart/form-data (preferred, avoids +33% base64 JSON bloat)
 * and application/json fallback.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId || user.isActive === false) {
      return NextResponse.json(
        {
          success: false,
          error: "Authentication required or account deactivated.",
        },
        { status: 401 }
      );
    }

    let base64Data = "";
    let mimeType = "";

    const contentType = req.headers.get("content-type") || "";
    const MAX_RAW_BYTES = 10 * 1024 * 1024;
    const MAX_BASE64_LENGTH = 14 * 1024 * 1024;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      const declaredMime = formData.get("mimeType");
      if (!file) {
        return NextResponse.json(
          { success: false, error: "No file provided in form data." },
          { status: 400 }
        );
      }

      if (file.size > MAX_RAW_BYTES) {
        return NextResponse.json(
          {
            success: false,
            error: "Document file exceeds maximum permitted size of 10MB.",
          },
          { status: 413 }
        );
      }

      const arrayBuffer = await file.arrayBuffer();
      if (arrayBuffer.byteLength === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Uploaded bill file is empty. Please re-select the document.",
          },
          { status: 400 }
        );
      }

      base64Data = Buffer.from(arrayBuffer).toString("base64");
      const rawMime =
        (typeof declaredMime === "string" && declaredMime.trim()) ||
        file.type ||
        inferMimeFromFilename(file.name);
      mimeType = rawMime || "application/octet-stream";
    } else {
      const body = await req.json();
      base64Data = body.base64Data || "";
      mimeType = body.mimeType || "";
    }

    if (!base64Data) {
      return NextResponse.json(
        {
          success: false,
          error: "No bill document data was received. Please re-select the file.",
        },
        { status: 400 }
      );
    }

    if (base64Data.length > MAX_BASE64_LENGTH) {
      return NextResponse.json(
        {
          success: false,
          error: "Document payload exceeds maximum permitted file size of 10MB.",
        },
        { status: 413 }
      );
    }

    const normalizedMime = mimeType.toLowerCase().split(";")[0].trim();
    if (normalizedMime && !ALLOWED_MIME_TYPES.has(normalizedMime)) {
      return NextResponse.json(
        {
          success: false,
          error: "Unsupported file type. Please upload a PDF, JPG, PNG, WEBP, or HEIC image.",
        },
        { status: 415 }
      );
    }

    const result = await extractBillData({
      base64Data,
      mimeType: normalizedMime,
      organizationId: user.organizationId,
    });

    if (!result.success) {
      if (result.needsKeySetup) {
        return NextResponse.json(
          {
            success: false,
            needsKeySetup: true,
            error: result.error,
          },
          { status: 200 }
        );
      }

      const errLower = (result.error || "").toLowerCase();
      const status =
        errLower.includes("rate limit") ||
        errLower.includes("quota") ||
        errLower.includes("429")
          ? 429
          : errLower.includes("timeout") || errLower.includes("took longer")
            ? 504
            : errLower.includes("high traffic") || errLower.includes("503")
              ? 503
              : 400;

      return NextResponse.json(
        {
          success: false,
          error: result.error,
        },
        { status }
      );
    }

    return NextResponse.json({
      success: true,
      data: result.data,
    });
  } catch (error: any) {
    console.error("POST /api/ai/scan-bill unexpected exception:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error?.message ||
          "An unexpected server error occurred during bill OCR extraction.",
      },
      { status: 500 }
    );
  }
}
