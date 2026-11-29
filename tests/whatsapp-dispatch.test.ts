import test from "node:test";
import assert from "node:assert/strict";
import {
  parseWhatsAppTemplate,
  sendUniversalWhatsAppMessage,
} from "../utils/whatsapp-parser";
import { getWhatsAppTemplateText, DEFAULT_WHATSAPP_TEMPLATES } from "../utils/whatsapp-templates";

test("1. parseWhatsAppTemplate replaces variables correctly and case-insensitively", () => {
  const template = "Hello {{customer_name}}, your order {{order_number}} is {{fulfillment_status}}! Total: {{amount}}. Invoice: {{invoice_url}}";
  const variables = {
    customer_name: "Rahul Sharma",
    order_number: "ORD-2026-001",
    fulfillment_status: "READY",
    amount: "₹2,500.00",
    invoice_url: "https://example.com/share/invoice/inv_123",
  };

  const output = parseWhatsAppTemplate(template, variables);
  assert.equal(
    output,
    "Hello Rahul Sharma, your order ORD-2026-001 is READY! Total: ₹2,500.00. Invoice: https://example.com/share/invoice/inv_123"
  );
});

test("2. getWhatsAppTemplateText retrieves template or falls back to industrial defaults", () => {
  const defaultOrderFormText = getWhatsAppTemplateText("order_form_sent");
  assert.ok(defaultOrderFormText.includes("Order Booking Details"));
  assert.ok(defaultOrderFormText.includes("{{order_form_url}}"));

  const customTemplates = {
    order_form_sent: {
      enabled: true,
      template: "Custom confirmation for {{customer_name}}: {{order_form_url}}",
    },
  };
  const customText = getWhatsAppTemplateText("order_form_sent", customTemplates);
  assert.equal(customText, "Custom confirmation for {{customer_name}}: {{order_form_url}}");
});

test("3. sendUniversalWhatsAppMessage strictly routes to Desktop Assistant when configured", async () => {
  let dispatchedPayload: any = null;

  const mockDispatchAction = async (payload: any) => {
    dispatchedPayload = payload;
    return {
      success: true,
      queueId: "wa_queue_test_123",
      isDesktopOnline: true,
    };
  };

  const result = await sendUniversalWhatsAppMessage(
    {
      phoneNumber: "9821716423",
      messageText: "Your spectacles are ready!",
      mediaUrl: "https://example.com/rx/123",
      mediaType: "DOCUMENT",
      templateKey: "order_complete",
      recipientName: "Gaurav Tiwari",
      shopId: "shop_punjab_opticals",
      shopSettings: {
        whatsappDispatchMode: "desktop_assistant",
      },
      showToast: false,
    },
    mockDispatchAction
  );

  assert.equal(result.success, true);
  assert.equal(result.mode, "desktop_assistant");
  assert.equal(result.isDesktopOnline, true);
  assert.equal(result.queueId, "wa_queue_test_123");
  assert.deepEqual(dispatchedPayload, {
    phoneNumber: "9821716423",
    messageText: "Your spectacles are ready!",
    mediaUrl: "https://example.com/rx/123",
    mediaType: "DOCUMENT",
    templateKey: "order_complete",
    recipientName: "Gaurav Tiwari",
    shopId: "shop_punjab_opticals",
    metadata: {},
  });
});

test("4. sendUniversalWhatsAppMessage reports offline queueing when Desktop Assistant is disconnected", async () => {
  const mockDispatchAction = async (payload: any) => {
    return {
      success: true,
      queueId: "wa_queue_offline_456",
      isDesktopOnline: false,
    };
  };

  const result = await sendUniversalWhatsAppMessage(
    {
      phoneNumber: "9821716423",
      messageText: "Order form booking link",
      mediaUrl: "https://example.com/order/456",
      templateKey: "order_form_sent",
      recipientName: "Deep Enterprises",
      shopId: "shop_punjab_opticals",
      shopSettings: {
        whatsappDispatchMode: "desktop_assistant",
      },
      showToast: false,
    },
    mockDispatchAction
  );

  assert.equal(result.success, true);
  assert.equal(result.mode, "desktop_assistant");
  assert.equal(result.isDesktopOnline, false);
  assert.equal(result.queueId, "wa_queue_offline_456");
});

test("5. sendUniversalWhatsAppMessage routes to WhatsApp Web when configured or by default", async () => {
  let dispatchActionCalled = false;
  const mockDispatchAction = async (payload: any) => {
    dispatchActionCalled = true;
    return { success: true };
  };

  // Explicit whatsapp_web
  const result1 = await sendUniversalWhatsAppMessage(
    {
      phoneNumber: "9821716423",
      messageText: "Tax invoice link",
      shopSettings: {
        whatsappDispatchMode: "whatsapp_web",
      },
      showToast: false,
    },
    mockDispatchAction
  );

  assert.equal(result1.success, true);
  assert.equal(result1.mode, "whatsapp_web");
  assert.equal(dispatchActionCalled, false);

  // Missing dispatch mode in settings defaults to whatsapp_web
  const result2 = await sendUniversalWhatsAppMessage(
    {
      phoneNumber: "9821716423",
      messageText: "Prescription link",
      shopSettings: {},
      showToast: false,
    },
    mockDispatchAction
  );

  assert.equal(result2.success, true);
  assert.equal(result2.mode, "whatsapp_web");
  assert.equal(dispatchActionCalled, false);
});

test("6. sendUniversalWhatsAppMessage routes to Official Meta Cloud API when configured", async () => {
  const resultConfigured = await sendUniversalWhatsAppMessage(
    {
      phoneNumber: "9821716423",
      messageText: "Official notification",
      shopSettings: {
        whatsappDispatchMode: "official_api",
        metaCloudApi: {
          isConfigured: true,
        },
      },
      showToast: false,
    },
    async () => ({ success: true })
  );

  assert.equal(resultConfigured.success, true);
  assert.equal(resultConfigured.mode, "official_api");

  // If Official API selected but not configured, falls back to whatsapp_web
  const resultUnconfigured = await sendUniversalWhatsAppMessage(
    {
      phoneNumber: "9821716423",
      messageText: "Official notification fallback",
      shopSettings: {
        whatsappDispatchMode: "official_api",
        metaCloudApi: {
          isConfigured: false,
        },
      },
      showToast: false,
    },
    async () => ({ success: true })
  );

  assert.equal(resultUnconfigured.success, true);
  assert.equal(resultUnconfigured.mode, "whatsapp_web");
});
