import test from "node:test";
import assert from "node:assert/strict";
import { handleEvaTranscribePost } from "@/eva/api/transcribeHandler";
import {
  EvaAuthError,
  resolveOwnerEvaContextFromUser,
  type TrustedContext,
} from "@/eva/security/contextGuard";
import {
  MAX_AUDIO_BYTES,
  transcribeEvaAudio,
} from "@/eva/llm/transcribeAudio";
import { checkEvaRateLimit } from "@/eva/rateLimit";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const SHOP_ID = "33333333-3333-4333-8333-333333333333";

const TRUSTED_CTX: TrustedContext = {
  organizationId: ORG_ID,
  ownerUserId: OWNER_ID,
  timezone: "Asia/Kolkata",
  allowedShopIds: [SHOP_ID],
};

function makeAudioFormRequest(
  bytes: Uint8Array,
  mimeType: string,
  fileName = "voice-note.wav",
  languageHint = "auto"
): Request {
  const form = new FormData();
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
  form.append("audio", blob, fileName);
  form.append("languageHint", languageHint);
  return new Request("http://localhost:3000/api/eva/transcribe", {
    method: "POST",
    body: form,
  });
}

test("1. Rejects Shop-role and unauthenticated callers with 403", async () => {
  const req = makeAudioFormRequest(new Uint8Array(2048), "audio/wav");

  const resShop = await handleEvaTranscribePost(req, {
    resolveContext: async () =>
      resolveOwnerEvaContextFromUser({
        id: OWNER_ID,
        email: "shop@example.com",
        fullName: "Shop User",
        role: "SHOP_MANAGER",
        organizationId: ORG_ID,
        shopId: SHOP_ID,
        avatarUrl: null,
        isActive: true,
      }),
  });
  assert.equal(resShop.status, 403);

  const resUnauth = await handleEvaTranscribePost(req, {
    resolveContext: async () => {
      throw new EvaAuthError("Forbidden: Unauthenticated", 403, "UNAUTHENTICATED");
    },
  });
  assert.equal(resUnauth.status, 403);
});

test("2. Rejects invalid MIME types, empty/tiny buffers (< 1 KB), and oversized (> 3 MB) files with 400", async () => {
  const baseDeps = {
    resolveContext: async () => TRUSTED_CTX,
    checkRateLimit: () => ({ allowed: true, remaining: 29, retryAfterSeconds: 0 }),
  };

  // Invalid MIME
  const badMimeReq = makeAudioFormRequest(
    new Uint8Array(2048),
    "application/x-msdownload",
    "malware.exe"
  );
  const badMimeRes = await handleEvaTranscribePost(badMimeReq, baseDeps);
  assert.equal(badMimeRes.status, 400);

  // Tiny buffer (< 1024 bytes)
  const tinyReq = makeAudioFormRequest(new Uint8Array(512), "audio/wav");
  const tinyRes = await handleEvaTranscribePost(tinyReq, baseDeps);
  assert.equal(tinyRes.status, 400);

  // Oversized buffer (> 3 MB)
  const hugeReq = makeAudioFormRequest(
    new Uint8Array(MAX_AUDIO_BYTES + 1024),
    "audio/wav"
  );
  const hugeRes = await handleEvaTranscribePost(hugeReq, baseDeps);
  assert.equal(hugeRes.status, 400);
});

test("3. Injects branch names, cleans transcript & silence, and writes eva_audit_logs telemetry", async () => {
  let capturedPrompt = "";
  let capturedMime = "";
  const auditEntries: Array<Record<string, unknown>> = [];

  const mockTranscribe = async (params: {
    organizationId: string;
    audioBase64: string;
    mimeType: string;
    languageHint?: "auto" | "en" | "hi";
  }) =>
    transcribeEvaAudio(params, {
      getOrgAiConfig: async () => ({
        apiKey: "test-key",
        model: "gemini-3.5-flash-lite",
        isConfigured: true,
      }),
      loadOrgShopNames: async () => ["Sector 76", "Gaur City", "Store 104"],
      generateTranscription: async (args) => {
        capturedPrompt = args.systemInstruction;
        capturedMime = args.mimeType;
        return {
          text: '"Show today sales for Sector 76 branch."',
          tokenUsage: {
            promptTokens: 120,
            completionTokens: 12,
            totalTokens: 132,
            model: "gemini-3.5-flash-lite",
          },
        };
      },
    });

  const req = makeAudioFormRequest(
    new Uint8Array(2048),
    "audio/webm;codecs=opus",
    "voice.webm",
    "en"
  );

  const res = await handleEvaTranscribePost(req, {
    resolveContext: async () => TRUSTED_CTX,
    checkRateLimit: () => ({ allowed: true, remaining: 29, retryAfterSeconds: 0 }),
    transcribeAudio: mockTranscribe,
    writeAuditLog: async (entry) => {
      auditEntries.push(entry as unknown as Record<string, unknown>);
      return {} as never;
    },
  });

  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    transcript: string;
    modelUsed: string;
    tokenUsage?: { totalTokenCount: number };
  };

  assert.equal(json.transcript, "Show today sales for Sector 76 branch.");
  assert.ok(capturedPrompt.includes("Sector 76"));
  assert.ok(capturedPrompt.includes("Gaur City"));
  assert.equal(capturedMime, "audio/webm");
  assert.equal(auditEntries.length, 1);
  assert.equal(auditEntries[0].toolName, "voice_transcribe");
  assert.equal(auditEntries[0].status, "success");
  assert.equal(auditEntries[0].rowCountReturned, 1);

  // Empty silence sentinel test
  const silenceResult = await transcribeEvaAudio(
    {
      organizationId: ORG_ID,
      audioBase64: "AAAA",
      mimeType: "audio/wav",
    },
    {
      getOrgAiConfig: async () => ({
        apiKey: "test-key",
        model: "gemini-3.5-flash-lite",
        isConfigured: true,
      }),
      loadOrgShopNames: async () => ["Store 104"],
      generateTranscription: async () => ({ text: '""' }),
    }
  );
  assert.equal(silenceResult.transcript, "");
});

test("4. Enforces 30 req/min rate limit with 429", async () => {
  const uniqueKeyOwner = "99999999-9999-4999-8999-999999999999";
  const now = Date.now();
  const customCtx: TrustedContext = {
    ...TRUSTED_CTX,
    ownerUserId: uniqueKeyOwner,
  };

  for (let i = 0; i < 30; i++) {
    const check = checkEvaRateLimit(`transcribe:${uniqueKeyOwner}`, 30, now + i);
    assert.equal(check.allowed, true);
  }

  const req = makeAudioFormRequest(new Uint8Array(2048), "audio/wav");
  const res = await handleEvaTranscribePost(req, {
    resolveContext: async () => customCtx,
    checkRateLimit: (key, max) => checkEvaRateLimit(key, max, now + 35),
  });
  assert.equal(res.status, 429);
  assert.ok(res.headers.get("Retry-After"));
});
