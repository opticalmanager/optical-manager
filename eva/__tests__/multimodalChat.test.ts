import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { and, eq } from "drizzle-orm";
import { db } from "../../lib/drizzle";
import { evaAttachments, profiles, shops } from "../../db/schema";
import { EvaAuthError, type TrustedContext } from "../security/contextGuard";
import type { EvaLlmProvider, EvaLlmTurnParams } from "../llm/provider";
import { handleEvaChatPost } from "../api/chatHandler";
import { createAttachment } from "../repositories/evaAttachments";
import type { EvaAttachment } from "../repositories/evaAttachments";

const DEMO_VISION_CARE_ORG_ID = "737709a3-6a37-48a0-84de-3dc1c043dc7a";

let demoOwnerId = "";
let demoShopId = "";
const createdAttachmentIds: string[] = [];

function parseSseChunks(raw: string): Array<{ event: string; data: unknown }> {
  const frames = raw.split("\n\n").filter((f) => f.trim().length > 0);
  return frames.map((frame) => {
    let event = "message";
    let dataStr = "{}";
    for (const line of frame.split("\n")) {
      if (line.startsWith("event: ")) event = line.slice(7).trim();
      if (line.startsWith("data: ")) dataStr = line.slice(6).trim();
    }
    return { event, data: JSON.parse(dataStr) };
  });
}

before(async () => {
  const [owner] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.role, "OWNER"),
        eq(profiles.organizationId, DEMO_VISION_CARE_ORG_ID)
      )
    )
    .limit(1);
  assert.ok(owner?.id, "Vision care optics OWNER profile is required");
  demoOwnerId = owner.id;

  const [shop] = await db
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.organizationId, DEMO_VISION_CARE_ORG_ID))
    .limit(1);
  assert.ok(shop?.id, "Vision care optics shop is required");
  demoShopId = shop.id;
});

after(async () => {
  for (const id of createdAttachmentIds) {
    await db.delete(evaAttachments).where(eq(evaAttachments.id, id));
  }
});

test("1. multipart/form-data JPEG upload forwards inlineAttachments to EvaLlmProvider and streams meta+delta+done", async () => {
  const jpegBytes = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  ]);
  const form = new FormData();
  form.append("message", "Analyze this customer Rx card");
  form.append(
    "files",
    new File([jpegBytes], "rx-card.jpg", { type: "image/jpeg" })
  );

  let capturedMessages: EvaLlmTurnParams["messages"] = [];
  const mockProvider: EvaLlmProvider = {
    async generateTurn(params) {
      capturedMessages = params.messages;
      params.onTextDelta?.("This looks like a customer prescription card.");
      return {
        text: "This looks like a customer prescription card.",
        toolCalls: [],
        model: "mock-fast",
        tokenUsage: { inputTokens: 120, outputTokens: 18 },
      };
    },
  };

  const ctx: TrustedContext = {
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    timezone: "Asia/Kolkata",
    allowedShopIds: [demoShopId],
  };

  const req = new Request("http://localhost:3000/api/eva/chat", {
    method: "POST",
    body: form,
  });

  const res = await handleEvaChatPost(req, {
    resolveContext: async () => ctx,
    provider: mockProvider,
    bypassPersistence: true,
    loadHistory: async () => [],
    loadPendingActions: async () => [],
    loadDirectory: async () => ({
      organizationName: "Vision care optics",
      shops: [
        {
          shopId: demoShopId,
          name: "Main Branch",
          city: "Noida",
          isActive: true,
        },
      ],
    }),
    attachmentCreator: async (input): Promise<EvaAttachment> => ({
      id: "att-test-jpeg-1",
      organizationId: input.organizationId,
      ownerUserId: input.ownerUserId,
      conversationId: null,
      messageId: null,
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileCategory: input.fileCategory,
      sizeBytes: input.sizeBytes,
      ephemeralBase64: input.ephemeralBase64 ?? null,
      parsedSpreadsheet: input.parsedSpreadsheet ?? null,
      extractedBillCache: null,
      expiresAt: new Date(Date.now() + 3600_000),
      createdAt: new Date(),
    }),
  });

  assert.equal(res.status, 200);
  const raw = await res.text();
  const events = parseSseChunks(raw);

  const metaEvent = events.find((e) => e.event === "meta");
  assert.ok(metaEvent, "meta event must be emitted");
  const metaData = metaEvent.data as {
    attachments?: Array<{ id: string; fileName: string; fileCategory: string }>;
  };
  assert.equal(metaData.attachments?.length, 1);
  assert.equal(metaData.attachments?.[0]?.fileName, "rx-card.jpg");
  assert.equal(metaData.attachments?.[0]?.fileCategory, "image");

  const deltaText = events
    .filter((e) => e.event === "delta")
    .map((e) => (e.data as { text: string }).text)
    .join("");
  assert.ok(deltaText.includes("prescription card"));

  assert.ok(
    events.some((e) => e.event === "done"),
    "done event must be emitted"
  );

  assert.equal(capturedMessages.length, 1);
  const tailMsg = capturedMessages[0];
  assert.equal(tailMsg?.inlineAttachments?.length, 1);
  assert.equal(tailMsg?.inlineAttachments?.[0]?.mimeType, "image/jpeg");
  assert.equal(tailMsg?.inlineAttachments?.[0]?.fileName, "rx-card.jpg");
  assert.equal(
    tailMsg?.inlineAttachments?.[0]?.base64Data,
    jpegBytes.toString("base64")
  );
  assert.ok(tailMsg?.content?.includes("[Current Turn Attachments]"));
  assert.ok(tailMsg?.content?.includes("att-test-jpeg-1"));
});

test("2. multipart/form-data XLSX upload parses spreadsheet and inspect_attachment_rows queries rows scoped to org+owner", async () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    { Brand: "RayBan", Model: "RB3025", MRP: 8990, Qty: 4 },
    { Brand: "Oakley", Model: "OX8046", MRP: 7490, Qty: 2 },
    { Brand: "RayBan", Model: "RX5154", MRP: 9590, Qty: 5 },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, "StockList");
  const xlsxBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

  const form = new FormData();
  form.append("message", "Filter RayBan items from this Excel sheet");
  form.append(
    "files",
    new File([new Uint8Array(xlsxBuf)], "frames-stock.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
  );

  let savedAttachmentId = "";
  let turnCount = 0;
  let sawSheetPreviewInPrompt = false;
  let sawInspectToolInAllowedList = false;

  const mockProvider: EvaLlmProvider = {
    async generateTurn(params) {
      turnCount += 1;
      if (turnCount === 1) {
        const lastMsg = params.messages[params.messages.length - 1];
        sawSheetPreviewInPrompt =
          Boolean(lastMsg?.content?.includes("StockList")) &&
          Boolean(lastMsg?.content?.includes("RayBan")) &&
          Boolean(lastMsg?.content?.includes("RX5154"));
        sawInspectToolInAllowedList = params.tools.some(
          (t) => t.name === "inspect_attachment_rows"
        );
        return {
          text: "",
          toolCalls: [
            {
              id: "call_inspect_1",
              name: "inspect_attachment_rows",
              args: {
                attachmentId: savedAttachmentId,
                sheetName: "StockList",
                searchQuery: "RayBan",
              },
            },
          ],
          model: "mock-fast",
        };
      }
      params.onTextDelta?.(
        "Found 2 RayBan rows in StockList (RB3025 and RX5154)."
      );
      return {
        text: "Found 2 RayBan rows in StockList (RB3025 and RX5154).",
        toolCalls: [],
        model: "mock-main",
      };
    },
  };

  const ctx: TrustedContext = {
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    timezone: "Asia/Kolkata",
    allowedShopIds: [demoShopId],
  };

  const req = new Request("http://localhost:3000/api/eva/chat", {
    method: "POST",
    body: form,
  });

  const res = await handleEvaChatPost(req, {
    resolveContext: async () => ctx,
    provider: mockProvider,
    bypassPersistence: true,
    loadHistory: async () => [],
    loadPendingActions: async () => [],
    loadDirectory: async () => ({
      organizationName: "Vision care optics",
      shops: [
        {
          shopId: demoShopId,
          name: "Main Branch",
          city: "Noida",
          isActive: true,
        },
      ],
    }),
    attachmentCreator: async (input) => {
      const created = await createAttachment(input);
      savedAttachmentId = created.id;
      createdAttachmentIds.push(created.id);
      return created;
    },
    auditWriter: async () => {},
  });

  assert.equal(res.status, 200);
  const raw = await res.text();
  const events = parseSseChunks(raw);

  assert.equal(sawSheetPreviewInPrompt, true);
  assert.equal(sawInspectToolInAllowedList, true);

  const tableEvent = events.find(
    (e) =>
      e.event === "structured_block" &&
      (e.data as { type?: string }).type === "table"
  );
  assert.ok(tableEvent, "inspect_attachment_rows should emit table structured_block");
  const tableData = (
    tableEvent.data as { data?: { rows?: Array<Record<string, unknown>> } }
  ).data;
  assert.equal(tableData?.rows?.length, 2);

  const deltaText = events
    .filter((e) => e.event === "delta")
    .map((e) => (e.data as { text: string }).text)
    .join("");
  assert.ok(deltaText.includes("Found 2 RayBan rows"));
});

test("3. Existing application/json POST /api/eva/chat remains 100% backwards-compatible", async () => {
  let receivedInlineAttachments: unknown = "unset";
  const mockProvider: EvaLlmProvider = {
    async generateTurn(params) {
      receivedInlineAttachments =
        params.messages[params.messages.length - 1]?.inlineAttachments;
      params.onTextDelta?.("Revenue summary ready.");
      return {
        text: "Revenue summary ready.",
        toolCalls: [],
        model: "mock-fast",
      };
    },
  };

  const ctx: TrustedContext = {
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    timezone: "Asia/Kolkata",
    allowedShopIds: [demoShopId],
  };

  const req = new Request("http://localhost:3000/api/eva/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Summarize today's sales" }),
  });

  const res = await handleEvaChatPost(req, {
    resolveContext: async () => ctx,
    provider: mockProvider,
    bypassPersistence: true,
    loadHistory: async () => [],
    loadPendingActions: async () => [],
    loadDirectory: async () => ({
      organizationName: "Vision care optics",
      shops: [
        {
          shopId: demoShopId,
          name: "Main Branch",
          city: "Noida",
          isActive: true,
        },
      ],
    }),
  });

  assert.equal(res.status, 200);
  const raw = await res.text();
  const events = parseSseChunks(raw);
  assert.equal(receivedInlineAttachments, undefined);
  assert.ok(events.some((e) => e.event === "delta"));
  assert.ok(events.some((e) => e.event === "done"));
});

test("4. Shop-role / non-Owner caller receives 403 on multipart/form-data upload", async () => {
  const form = new FormData();
  form.append("message", "Upload bill");
  form.append(
    "files",
    new File([Buffer.from([0xff, 0xd8, 0xff, 0xe0])], "bill.jpg", {
      type: "image/jpeg",
    })
  );

  const req = new Request("http://localhost:3000/api/eva/chat", {
    method: "POST",
    body: form,
  });

  const res = await handleEvaChatPost(req, {
    resolveContext: async () => {
      throw new EvaAuthError("Only Organization Owners can access Eva.", 403);
    },
  });

  assert.equal(res.status, 403);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, "Only Organization Owners can access Eva.");
});
