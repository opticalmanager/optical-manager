import { NextResponse } from "next/server";
import {
  EvaAuthError,
  TenantAccessError,
  resolveOwnerEvaContext,
} from "@/eva/security/contextGuard";
import { checkEvaRateLimit } from "@/eva/rateLimit";
import { recordEvaAuditLog } from "@/eva/repositories/evaStorage";
import {
  ALLOWED_AUDIO_MIME_TYPES,
  MAX_AUDIO_BYTES,
  MIN_AUDIO_BYTES,
  normalizeAudioMimeType,
  transcribeEvaAudio,
} from "@/eva/llm/transcribeAudio";

const TRANSCRIBE_RATE_LIMIT_PER_MIN = 30;

export interface EvaTranscribeHandlerDeps {
  resolveContext?: typeof resolveOwnerEvaContext;
  checkRateLimit?: typeof checkEvaRateLimit;
  transcribeAudio?: typeof transcribeEvaAudio;
  writeAuditLog?: typeof recordEvaAuditLog;
}

export async function handleEvaTranscribePost(
  request: Request,
  deps: EvaTranscribeHandlerDeps = {}
): Promise<Response> {
  const startedAt = Date.now();
  const resolveContext = deps.resolveContext ?? resolveOwnerEvaContext;
  const checkLimit = deps.checkRateLimit ?? checkEvaRateLimit;
  const transcribe = deps.transcribeAudio ?? transcribeEvaAudio;
  const writeAudit = deps.writeAuditLog ?? recordEvaAuditLog;

  let ctx: Awaited<ReturnType<typeof resolveOwnerEvaContext>>;
  try {
    ctx = await resolveContext(request);
  } catch (err) {
    if (err instanceof EvaAuthError || err instanceof TenantAccessError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Forbidden: Owner access required." },
      { status: 403 }
    );
  }

  const rate = checkLimit(
    `transcribe:${ctx.ownerUserId}`,
    TRANSCRIBE_RATE_LIMIT_PER_MIN
  );
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many voice requests. Please wait ${rate.retryAfterSeconds}s and try again.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid multipart form data." },
      { status: 400 }
    );
  }

  const audioEntry = formData.get("audio");
  if (!audioEntry || !(audioEntry instanceof Blob)) {
    return NextResponse.json(
      { error: "Audio file is required." },
      { status: 400 }
    );
  }

  const fileName =
    audioEntry instanceof File ? audioEntry.name : "voice-note.wav";
  const normalizedMime = normalizeAudioMimeType(audioEntry.type, fileName);

  if (!ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime)) {
    return NextResponse.json(
      {
        error: `Unsupported audio format (${normalizedMime || "unknown"}). Supported: WAV, MP3, MP4, OGG, AAC, WEBM, FLAC.`,
      },
      { status: 400 }
    );
  }

  if (audioEntry.size < MIN_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "Audio recording is empty or too short." },
      { status: 400 }
    );
  }

  if (audioEntry.size > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "Audio file exceeds the 3 MB limit (max 60 seconds)." },
      { status: 400 }
    );
  }

  const rawHint = formData.get("languageHint");
  const languageHint: "auto" | "en" | "hi" =
    rawHint === "en" || rawHint === "hi" ? rawHint : "auto";

  try {
    const arrayBuffer = await audioEntry.arrayBuffer();
    if (arrayBuffer.byteLength < MIN_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Audio buffer is empty or corrupt." },
        { status: 400 }
      );
    }
    if (arrayBuffer.byteLength > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Audio file exceeds the 3 MB limit." },
        { status: 400 }
      );
    }

    const audioBase64 = Buffer.from(arrayBuffer).toString("base64");
    const result = await transcribe({
      organizationId: ctx.organizationId,
      audioBase64,
      mimeType: normalizedMime,
      languageHint,
    });

    const executionMs = Date.now() - startedAt;
    await writeAudit({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      toolName: "voice_transcribe",
      actionType: "read",
      sanitizedArgs: {
        mimeType: normalizedMime,
        sizeBytes: arrayBuffer.byteLength,
        languageHint,
        modelUsed: result.modelUsed,
      },
      rowCountReturned: result.transcript ? 1 : 0,
      executionMs,
      status: "success",
    }).catch(() => {});

    return NextResponse.json({
      transcript: result.transcript,
      modelUsed: result.modelUsed,
      tokenUsage: result.tokenUsage,
    });
  } catch (err) {
    const executionMs = Date.now() - startedAt;
    const message =
      err instanceof Error && err.message === "EVA_LLM_NOT_CONFIGURED"
        ? "Gemini API key is not configured for this organization."
        : err instanceof Error && err.message === "TRANSCRIBE_TIMEOUT"
          ? "Voice transcription timed out. Please try a shorter clip."
          : "Unable to transcribe audio right now. Please try again.";

    await writeAudit({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      toolName: "voice_transcribe",
      actionType: "read",
      sanitizedArgs: {
        mimeType: normalizedMime,
        sizeBytes: audioEntry.size,
        languageHint,
      },
      rowCountReturned: 0,
      executionMs,
      status: "error",
      errorCode:
        err instanceof Error ? err.message.slice(0, 60) : "TRANSCRIBE_ERROR",
    }).catch(() => {});

    const status =
      err instanceof Error && err.message === "TRANSCRIBE_TIMEOUT" ? 504 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
