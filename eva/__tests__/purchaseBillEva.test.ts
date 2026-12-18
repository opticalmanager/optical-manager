import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import { db } from "../../lib/drizzle";
import {
  evaAttachments,
  evaAuditLogs,
  evaConversations,
  evaMessages,
  evaPendingActions,
  profiles,
  shops,
} from "../../db/schema";
import {
  TenantAccessError,
  type TrustedContext,
} from "../security/contextGuard";
import { createAttachment } from "../repositories/evaAttachments";
import { createEvaConversation } from "../repositories/evaStorage";
import {
  prepareShopPurchasePayload,
  scanPurchaseBillAttachments,
} from "../adapters/purchaseBillAdapter";
import { draftCreatePurchaseOrderTool } from "../tools/writes/purchases/purchaseWriteTools";
import { routeToolsForTurn } from "../orchestrator/domainRouter";
import { runEvaTurn } from "../orchestrator/runEvaTurn";
import { executeApprovedAction } from "../executor/commitEngine";
import type { EvaLlmProvider } from "../llm/provider";
import type { ExtractedBillData } from "../../types/bill-scan";

const DEMO_VISION_CARE_ORG_ID = "737709a3-6a37-48a0-84de-3dc1c043dc7a";
const FOREIGN_SHOP_ID = "99999999-9999-4999-8999-999999999999";

let demoOwnerId = "";
let demoShopId = "";
let demoShop2Id: string | null = null;
const createdAttachmentIds: string[] = [];
const createdConversationIds: string[] = [];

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

  const orgShops = await db
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.organizationId, DEMO_VISION_CARE_ORG_ID))
    .limit(2);
  assert.ok(orgShops.length >= 1, "Vision care optics shop is required");
  demoShopId = orgShops[0].id;
  demoShop2Id = orgShops[1]?.id ?? null;
});

after(async () => {
  for (const convId of createdConversationIds) {
    await db
      .delete(evaAuditLogs)
      .where(eq(evaAuditLogs.conversationId, convId));
    await db
      .delete(evaPendingActions)
      .where(eq(evaPendingActions.conversationId, convId));
    await db
      .delete(evaMessages)
      .where(eq(evaMessages.conversationId, convId));
    await db
      .delete(evaConversations)
      .where(eq(evaConversations.id, convId));
  }
  for (const attId of createdAttachmentIds) {
    await db.delete(evaAttachments).where(eq(evaAttachments.id, attId));
  }
});

test("1. Multi-image bill extraction merges items cleanly and caches in eva_attachments", async () => {
  const att1 = await createAttachment({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    fileName: "bill-page-1.jpg",
    mimeType: "image/jpeg",
    fileCategory: "image",
    sizeBytes: 1024,
    ephemeralBase64: Buffer.from("page-1-bytes").toString("base64"),
  });
  const att2 = await createAttachment({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    fileName: "bill-page-2.jpg",
    mimeType: "image/jpeg",
    fileCategory: "image",
    sizeBytes: 1024,
    ephemeralBase64: Buffer.from("page-2-bytes").toString("base64"),
  });
  createdAttachmentIds.push(att1.id, att2.id);

  let extractorCalls = 0;
  const mockExtractor = async ({ base64Data }: { base64Data: string }) => {
    extractorCalls += 1;
    const decoded = Buffer.from(base64Data, "base64").toString("utf8");
    if (decoded === "page-1-bytes") {
      return {
        success: true,
        data: {
          vendorName: "Luxottica India",
          vendorGstin: "27AABCL1234A1Z5",
          invoiceNumber: "INV-2026-001",
          invoiceDate: "2026-12-18",
          taxType: "SGST_CGST" as const,
          taxRule: "EXCLUDE" as const,
          rawItemCount: 1,
          items: [
            {
              id: "p1-1",
              productName: "RayBan RB3025",
              productCode: "SUP-3025",
              category: "SUNGLASSES" as const,
              hsnCode: "90041000",
              quantity: 2,
              unitPrice: 3000,
              basePrice: 3000,
              gstPercent: 18,
              cgstPercent: 9,
              cgstAmount: 540,
              sgstPercent: 9,
              sgstAmount: 540,
              igstPercent: 0,
              igstAmount: 0,
              purchasePrice: 3540,
              totalPurchasePrice: 7080,
              retailPrice: 0,
            },
          ],
        },
      };
    }
    return {
      success: true,
      data: {
        vendorName: "Luxottica India",
        invoiceNumber: "INV-2026-001",
        invoiceDate: "2026-12-18",
        taxType: "SGST_CGST" as const,
        taxRule: "EXCLUDE" as const,
        rawItemCount: 1,
        items: [
          {
            id: "p2-1",
            productName: "Oakley OX8046",
            productCode: "SUP-8046",
            category: "FRAME" as const,
            hsnCode: "90031100",
            quantity: 1,
            unitPrice: 4000,
            basePrice: 4000,
            gstPercent: 12,
            cgstPercent: 6,
            cgstAmount: 240,
            sgstPercent: 6,
            sgstAmount: 240,
            igstPercent: 0,
            igstAmount: 0,
            purchasePrice: 4480,
            totalPurchasePrice: 4480,
            retailPrice: 0,
          },
        ],
      },
    };
  };

  const firstRun = await scanPurchaseBillAttachments(
    {
      attachmentIds: [att1.id, att2.id],
      organizationId: DEMO_VISION_CARE_ORG_ID,
      ownerUserId: demoOwnerId,
    },
    { extractor: mockExtractor }
  );

  assert.equal(extractorCalls, 2);
  assert.equal(firstRun.freshCount, 2);
  assert.equal(firstRun.cachedCount, 0);
  assert.equal(firstRun.extractedBill.items.length, 2);
  assert.equal(firstRun.extractedBill.totalAmount, 11560);
  assert.equal(firstRun.extractedBill.totalGst, 1560);

  // Second run must hit extracted_bill_cache and NOT call extractor
  const secondRun = await scanPurchaseBillAttachments(
    {
      attachmentIds: [att1.id, att2.id],
      organizationId: DEMO_VISION_CARE_ORG_ID,
      ownerUserId: demoOwnerId,
    },
    { extractor: mockExtractor }
  );
  assert.equal(extractorCalls, 2);
  assert.equal(secondRun.freshCount, 0);
  assert.equal(secondRun.cachedCount, 2);
  assert.equal(secondRun.extractedBill.items.length, 2);
});

test("2. prepareShopPurchasePayload assigns shop barcode series and blocks foreign shopId (Anti-IDOR)", async () => {
  const sampleBill: ExtractedBillData = {
    vendorName: "Test Frame Supplier",
    invoiceNumber: "PO-TEST-99",
    invoiceDate: "2026-12-18",
    taxType: "SGST_CGST",
    taxRule: "EXCLUDE",
    rawItemCount: 1,
    items: [
      {
        id: "item-1",
        productName: "Vogue VO5234",
        productCode: "VENDOR-CODE-1",
        category: "FRAME",
        hsnCode: "90031100",
        quantity: 2,
        unitPrice: 1500,
        basePrice: 1500,
        gstPercent: 12,
        cgstPercent: 6,
        cgstAmount: 180,
        sgstPercent: 6,
        sgstAmount: 180,
        igstPercent: 0,
        igstAmount: 0,
        purchasePrice: 1680,
        totalPurchasePrice: 3360,
        retailPrice: 0,
      },
    ],
  };

  const preparedA = await prepareShopPurchasePayload({
    extractedBill: sampleBill,
    organizationId: DEMO_VISION_CARE_ORG_ID,
    targetShopId: demoShopId,
  });

  assert.equal(preparedA.shopId, demoShopId);
  assert.equal(preparedA.items.length, 1);
  assert.ok(preparedA.items[0].productCode.length > 0);
  assert.equal(preparedA.items[0].barcodeRangeCodes.length, 2);
  assert.equal(preparedA.items[0].vendorBillCode, "VENDOR-CODE-1");
  assert.ok(preparedA.items[0].details?.includes("VENDOR-CODE-1"));

  if (demoShop2Id) {
    const preparedB = await prepareShopPurchasePayload({
      extractedBill: sampleBill,
      organizationId: DEMO_VISION_CARE_ORG_ID,
      targetShopId: demoShop2Id,
    });
    assert.equal(preparedB.shopId, demoShop2Id);
    assert.equal(preparedB.items[0].barcodeRangeCodes.length, 2);
  }

  await assert.rejects(
    () =>
      prepareShopPurchasePayload({
        extractedBill: sampleBill,
        organizationId: DEMO_VISION_CARE_ORG_ID,
        targetShopId: FOREIGN_SHOP_ID,
      }),
    (err: unknown) => err instanceof TenantAccessError
  );
});

test("3. Domain router loads purchase tools for attachments/purchase intent, and draft_create_purchase_order creates pending_action without mutating DB until approved", async () => {
  const routed = routeToolsForTurn({
    userMessage: "Add this supplier bill to Main Branch",
    hasImageOrPdfAttachments: true,
  });
  const toolNames = routed.tools.map((t) => t.name);
  assert.ok(toolNames.includes("scan_purchase_bill_attachment"));
  assert.ok(toolNames.includes("draft_create_purchase_order"));

  const conv = await createEvaConversation({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    title: "Purchase Bill Test",
  });
  createdConversationIds.push(conv.id);

  const ctx: TrustedContext = {
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    timezone: "Asia/Kolkata",
    allowedShopIds: [demoShopId],
  };

  let createPurchaseCalled = false;
  let llmCallCount = 0;
  const mockProvider: EvaLlmProvider = {
    async generateTurn() {
      llmCallCount += 1;
      if (llmCallCount === 1) {
        return {
          text: "",
          toolCalls: [
            {
              id: "call_po_draft_1",
              name: "draft_create_purchase_order",
              args: {
                targetShopId: demoShopId,
                newVendorName: "Demo Optics Wholesale",
                invoiceNumber: "EVA-PO-001",
                invoiceDate: "2026-12-18",
                taxType: "SGST_CGST",
                taxRule: "EXCLUDE",
                items: [
                  {
                    productName: "Titan Frame T101",
                    category: "FRAME",
                    hsnCode: "90031100",
                    quantity: 2,
                    unitPrice: 1000,
                    gstPercent: 12,
                    retailPrice: 2200,
                  },
                ],
              },
            },
          ],
          model: "mock-fast",
        };
      }
      return {
        text: "I have prepared a Purchase Order confirmation card for **EVA-PO-001**. Please review and click Approve.",
        toolCalls: [],
        model: "mock-main",
      };
    },
  };

  let emittedPendingActionId = "";
  const turnRes = await runEvaTurn({
    trustedContext: ctx,
    conversationId: conv.id,
    userMessage: "Draft purchase order EVA-PO-001",
    provider: mockProvider,
    callbacks: {
      onPendingAction: (p) => {
        emittedPendingActionId = p.actionId;
      },
    },
    auditWriter: async () => {},
  });

  assert.ok(emittedPendingActionId, "Tier 2 pending action must be created");
  assert.equal(createPurchaseCalled, false);
  assert.ok(
    turnRes.structuredBlocks.some((b) => b.type === "confirmation_card")
  );

  // Confirming executes the commit engine and logs eva_audit_logs
  const commitRes = await executeApprovedAction(
    emittedPendingActionId,
    ctx,
    { invoiceNumber: "EVA-PO-001-CONFIRMED" },
    {
      executeMutation: async ({ payload }) => {
        createPurchaseCalled = true;
        const prepared = await prepareShopPurchasePayload({
          extractedBill: {
            vendorName: String(payload.newVendorName || "Demo Optics Wholesale"),
            invoiceNumber: String(payload.invoiceNumber),
            invoiceDate: String(payload.invoiceDate),
            taxType: "SGST_CGST",
            taxRule: "EXCLUDE",
            rawItemCount: 1,
            items: [
              {
                id: "1",
                productName: "Titan Frame T101",
                category: "FRAME",
                quantity: 2,
                unitPrice: 1000,
                basePrice: 1000,
                gstPercent: 12,
                cgstPercent: 6,
                cgstAmount: 120,
                sgstPercent: 6,
                sgstAmount: 120,
                igstPercent: 0,
                igstAmount: 0,
                purchasePrice: 1120,
                totalPurchasePrice: 2240,
                retailPrice: 2200,
              },
            ],
          },
          organizationId: ctx.organizationId,
          targetShopId: String(payload.targetShopId),
        });
        return {
          targetEntityId: "00000000-0000-4000-8000-000000000777",
          beforeSnapshot: null,
          afterSnapshot: {
            purchaseOrderId: "00000000-0000-4000-8000-000000000777",
            purchaseNumber: prepared.invoiceNumber,
            itemCount: prepared.items.length,
            totalAmount: prepared.totalAmount,
            assignedBarcodes: prepared.items.flatMap((i) => i.barcodeRangeCodes),
          },
          summaryMessage: `Created Purchase Order #${prepared.invoiceNumber}`,
        };
      },
    }
  );

  assert.equal(commitRes.ok, true);
  assert.equal(commitRes.statusCode, 200);
  assert.equal(createPurchaseCalled, true);
  assert.equal(commitRes.receipt?.ownerEditedBeforeConfirm, true);

  const [auditRow] = await db
    .select()
    .from(evaAuditLogs)
    .where(eq(evaAuditLogs.pendingActionId, emittedPendingActionId))
    .limit(1);
  assert.ok(auditRow, "eva_audit_logs entry must exist after confirmation");
  assert.equal(auditRow.actionType, "write_confirmed");
  assert.equal(auditRow.toolName, draftCreatePurchaseOrderTool.name);
});
