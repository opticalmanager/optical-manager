import { GoogleGenerativeAI } from "@google/generative-ai";
import { eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { shops, type EvaTokenUsage } from "@/db/schema";
import { getOrganizationAiConfig } from "@/services/organization.service";
import { resolveGeminiModel, sanitizeGeminiApiKey } from "@/utils/ai.utils";
import { estimateTurnCostUsd } from "@/eva/llm/pricing";

export const MAX_AUDIO_BYTES = 3 * 1024 * 1024; // 3 MB
export const MIN_AUDIO_BYTES = 1024; // 1 KB
export const TRANSCRIBE_TIMEOUT_MS = 15_000;

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/ogg",
  "audio/aac",
  "audio/webm",
  "audio/flac",
]);

const EXT_TO_MIME: Record<string, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  mpeg: "audio/mpeg",
  mp4: "audio/mp4",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  aac: "audio/aac",
  webm: "audio/webm",
  flac: "audio/flac",
};

const shopNamesCache = new Map<string, { names: string[]; expiresAt: number }>();
const SHOP_CACHE_TTL_MS = 5 * 60 * 1000;

export function normalizeAudioMimeType(rawMime?: string | null, fileName?: string): string {
  const base = (rawMime || "").split(";")[0].trim().toLowerCase();
  if (base === "audio/x-wav" || base === "audio/wave") return "audio/wav";
  if (base === "audio/x-m4a" || base === "audio/m4a") return "audio/mp4";
  if (base && ALLOWED_AUDIO_MIME_TYPES.has(base)) return base;

  if (fileName) {
    const ext = fileName.split(".").pop()?.toLowerCase() || "";
    if (ext && EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  }
  return base;
}

async function defaultLoadOrgShopNames(organizationId: string): Promise<string[]> {
  const now = Date.now();
  const cached = shopNamesCache.get(organizationId);
  if (cached && cached.expiresAt > now) {
    return cached.names;
  }

  const rows = await db
    .select({ name: shops.name, nickname: shops.nickname })
    .from(shops)
    .where(eq(shops.organizationId, organizationId));

  const names = Array.from(
    new Set(
      rows
        .flatMap((r) => [r.nickname, r.name])
        .map((n) => (n || "").trim())
        .filter(Boolean)
    )
  ).slice(0, 30);

  shopNamesCache.set(organizationId, {
    names,
    expiresAt: now + SHOP_CACHE_TTL_MS,
  });
  return names;
}

export function buildTranscriptionPrompts(
  branchNames: string[],
  languageHint: "auto" | "en" | "hi" = "auto"
): { systemInstruction: string; userPrompt: string } {
  const branchText =
    branchNames.length > 0 ? branchNames.join(", ") : "Main Store";

  const hintLine =
    languageHint === "hi"
      ? "Language hint: Hindi / Hinglish."
      : languageHint === "en"
        ? "Language hint: Indian English."
        : "Language hint: Auto-detect (Indian English, Hindi, or Hinglish).";

  const systemInstruction = [
    "You are a precision speech-to-text transcriber for an Indian Optical Retail & Clinic CRM.",
    "Return ONLY the clean, punctuated transcript as plain text. No preamble, no quotes, no markdown, no explanations.",
    "Handle Indian English, Hindi, and Hinglish naturally: transcribe Hinglish commands cleanly in Roman script / natural English business phrasing unless the speaker clearly speaks pure Devanagari Hindi. Keep all numbers, rupee amounts, dates, and optical specs exact.",
    `Organization branches: ${branchText}.`,
    "Optical brands & domain vocabulary: Ray-Ban, Titan, Oakley, Essilor, Crizal, Zeiss, Bausch & Lomb, Acuvue, SPH, CYL, AXIS, ADD, PD, OD, OS, progressive, bifocal, blue cut, GST, HSN, MRP, dues, inward, lab fitting, chasma.",
    'If the audio is silent, unintelligible noise, or contains no speech, return an exact empty string "" (nothing else).',
  ].join(" ");

  const userPrompt = `Transcribe this voice command accurately. ${hintLine}`;

  return { systemInstruction, userPrompt };
}

function cleanTranscriptText(raw: string): string {
  let text = (raw || "").trim();
  if (text === '""' || text === "''" || text.toLowerCase() === "[silence]") {
    return "";
  }
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

export interface TranscribeEvaAudioParams {
  organizationId: string;
  audioBase64: string;
  mimeType: string;
  languageHint?: "auto" | "en" | "hi";
}

export interface TranscribeEvaAudioResult {
  transcript: string;
  modelUsed: string;
  tokenUsage?: EvaTokenUsage;
}

export interface TranscribeEvaAudioDeps {
  getOrgAiConfig?: typeof getOrganizationAiConfig;
  loadOrgShopNames?: (organizationId: string) => Promise<string[]>;
  generateTranscription?: (args: {
    apiKey: string;
    modelName: string;
    systemInstruction: string;
    userPrompt: string;
    mimeType: string;
    base64Data: string;
    timeoutMs: number;
  }) => Promise<{ text: string; tokenUsage?: EvaTokenUsage }>;
}

async function defaultGenerateTranscription(args: {
  apiKey: string;
  modelName: string;
  systemInstruction: string;
  userPrompt: string;
  mimeType: string;
  base64Data: string;
  timeoutMs: number;
}): Promise<{ text: string; tokenUsage?: EvaTokenUsage }> {
  const genAI = new GoogleGenerativeAI(args.apiKey);
  const model = genAI.getGenerativeModel({
    model: args.modelName,
    systemInstruction: args.systemInstruction,
    generationConfig: {
      temperature: 0.0,
      maxOutputTokens: 512,
    },
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs);

  try {
    const result = await Promise.race([
      model.generateContent(
        {
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType: args.mimeType,
                    data: args.base64Data,
                  },
                },
                { text: args.userPrompt },
              ],
            },
          ],
        },
        { signal: controller.signal }
      ),
      new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error("TRANSCRIBE_TIMEOUT")),
          args.timeoutMs
        );
      }),
    ]);

    const response = result.response;
    const text = response.text() || "";
    const usageMeta = response.usageMetadata;

    const tokenUsage: EvaTokenUsage | undefined = usageMeta
      ? {
          promptTokenCount: usageMeta.promptTokenCount ?? 0,
          candidatesTokenCount: usageMeta.candidatesTokenCount ?? 0,
          totalTokenCount: usageMeta.totalTokenCount ?? 0,
          modelUsed: args.modelName,
          estimatedCostUsd: estimateTurnCostUsd(
            args.modelName,
            usageMeta.promptTokenCount ?? 0,
            usageMeta.candidatesTokenCount ?? 0
          ),
        }
      : undefined;

    return { text, tokenUsage };
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeEvaAudio(
  params: TranscribeEvaAudioParams,
  deps: TranscribeEvaAudioDeps = {}
): Promise<TranscribeEvaAudioResult> {
  const getAiConfig = deps.getOrgAiConfig ?? getOrganizationAiConfig;
  const loadShops = deps.loadOrgShopNames ?? defaultLoadOrgShopNames;
  const runTranscribe =
    deps.generateTranscription ?? defaultGenerateTranscription;

  const [orgAiConfig, branchNames] = await Promise.all([
    getAiConfig(params.organizationId),
    loadShops(params.organizationId),
  ]);

  const apiKey =
    sanitizeGeminiApiKey(process.env.EVA_LLM_API_KEY) || orgAiConfig.apiKey;
  if (!apiKey) {
    throw new Error("EVA_LLM_NOT_CONFIGURED");
  }

  const rawModel =
    process.env.EVA_MODEL_TRANSCRIBE ||
    process.env.EVA_MODEL_FAST ||
    orgAiConfig.model ||
    "gemini-3.5-flash-lite";
  const modelName = resolveGeminiModel(rawModel);

  const { systemInstruction, userPrompt } = buildTranscriptionPrompts(
    branchNames,
    params.languageHint ?? "auto"
  );

  const result = await runTranscribe({
    apiKey,
    modelName,
    systemInstruction,
    userPrompt,
    mimeType: params.mimeType,
    base64Data: params.audioBase64,
    timeoutMs: TRANSCRIBE_TIMEOUT_MS,
  });

  return {
    transcript: cleanTranscriptText(result.text),
    modelUsed: modelName,
    tokenUsage: result.tokenUsage,
  };
}
