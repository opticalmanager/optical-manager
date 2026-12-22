"use client";

import React, { useState } from "react";
import { OrderItem } from "@/services/order.service";
import { offlineDB } from "@/lib/offline/db";
import { getShopSettingsAction } from "@/actions/shop-settings.actions";
import { getCustomerPrescriptionsAction } from "@/actions/prescription.actions";
import { dispatchWhatsAppMessageAction } from "@/actions/desktop-wa.actions";
import { getLivePublicInvoiceUrl, getLivePublicReceiptUrl, getLivePublicPrescriptionUrl } from "@/lib/gst-utils";
import { resolveOrderPrescriptionPair } from "@/lib/prescription-helpers";
import { parseWhatsAppTemplate, openWhatsAppChat, sendUniversalWhatsAppMessage } from "@/utils/whatsapp-parser";
import { getWhatsAppTemplateText } from "@/utils/whatsapp-templates";
import { formatCurrency } from "@/lib/utils";
import { safeFormatDateLocale } from "@/lib/invoice-helpers";
import { isPlaceholderPhoneNumber } from "@/lib/invoice-customer-policy";
import { updateCustomerPhoneAction } from "@/actions/customer.actions";
import { WhatsAppPhonePromptModal } from "@/components/shop/WhatsAppPhonePromptModal";
import { toast } from "sonner";
import { 
  Send, 
  FileText, 
  FileCheck, 
  Eye, 
  CheckCircle2, 
  DollarSign, 
  Clock, 
  X, 
  PhoneCall, 
  Loader2 
} from "lucide-react";

interface OrdersWhatsAppActionProps {
  order: OrderItem;
}

export const WhatsAppIcon = ({ className = "w-4 h-4 fill-current" }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.513 2.262 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.502-5.724-1.455L0 24zm6.59-4.846c1.6.95 3.188 1.449 4.625 1.451 5.48-.002 9.932-4.448 9.935-9.923.001-2.652-1.03-5.143-2.905-7.018C16.426 1.79 13.931.758 11.28.758c-5.478 0-9.93 4.447-9.934 9.925-.001 1.84.482 3.633 1.4 5.207L1.687 22.3l6.59-1.737zM18.82 15.09c-.317-.159-1.88-.93-2.171-1.036-.29-.105-.503-.158-.714.159-.211.318-.82 1.036-1.006 1.248-.185.213-.37.24-.688.082-1.815-.91-2.997-1.615-4.14-3.582-.28-.487.323-.452.923-1.65.1-.2.05-.375-.025-.533-.075-.16-.625-1.507-.856-2.07-.225-.544-.452-.47-.62-.478-.153-.008-.33-.008-.507-.008-.178 0-.468.067-.714.34-.246.273-.94.92-.94 2.247 0 1.327.962 2.607 1.096 2.785.134.178 1.895 2.898 4.59 4.067.64.278 1.14.444 1.53.567.644.205 1.23.176 1.693.107.518-.077 1.58-.646 1.802-1.24.22-.593.22-1.102.155-1.21-.065-.108-.24-.159-.556-.32z" />
  </svg>
);

export function OrdersWhatsAppAction({ order }: OrdersWhatsAppActionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [pendingTemplateKey, setPendingTemplateKey] = useState<string | null>(null);

  // Fallback Phone Input Modal
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [isSavingPhone, setIsSavingPhone] = useState(false);

  const isFullyPaid = parseFloat(order.balanceDue) === 0;

  const handleSelectTemplate = (templateKey: string) => {
    setIsOpen(false);
    const targetPhone = order.customerPhone?.replace(/[^\d]/g, "") || "";
    if (targetPhone.length >= 10 && !isPlaceholderPhoneNumber(targetPhone)) {
      executeDispatch(targetPhone, templateKey);
    } else {
      setPendingTemplateKey(templateKey);
      setShowPhoneModal(true);
    }
  };

  const handlePhoneConfirm = async (phone10: string, saveToProfile: boolean) => {
    if (saveToProfile && order.customerId) {
      setIsSavingPhone(true);
      try {
        const res = await updateCustomerPhoneAction(order.customerId, phone10);
        if (res.success) {
          toast.success("Customer mobile number saved.");
        } else {
          toast.error(res.message || "Could not save phone number, sending anyway.");
        }
      } catch {
        toast.error("Could not save phone number, sending anyway.");
      } finally {
        setIsSavingPhone(false);
      }
    }
    setShowPhoneModal(false);
    if (pendingTemplateKey) {
      const key = pendingTemplateKey;
      setPendingTemplateKey(null);
      executeDispatch(phone10, key);
    }
  };

  const executeDispatch = async (phoneNumber: string, templateKey: string) => {
    setIsSending(true);
    try {
      // 1. Resolve Shop Settings (online-first with fast IndexedDB fallback)
      let shopData: any = null;
      const isDeviceOnline = typeof navigator !== "undefined" ? navigator.onLine : true;

      if (isDeviceOnline) {
        try {
          const fetchPromise = getShopSettingsAction(order.shopId);
          const timeoutPromise = new Promise<{ success: false }>((resolve) =>
            setTimeout(() => resolve({ success: false }), 2500)
          );
          const settingsRes = await Promise.race([fetchPromise, timeoutPromise]);
          if (settingsRes && "success" in settingsRes && settingsRes.success && settingsRes.data) {
            shopData = settingsRes.data;
            if (shopData.id) {
              offlineDB.cached_shop_profile
                .put({
                  id: shopData.id,
                  organizationId: shopData.organizationId || "",
                  name: shopData.name,
                  phone: shopData.phone,
                  address: shopData.address,
                  settings: shopData.settings,
                  updatedAt: new Date().toISOString(),
                })
                .catch(() => {});
            }
          }
        } catch (fetchErr) {
          console.warn("[OrdersWhatsAppAction] Live settings fetch error:", fetchErr);
        }
      }

      if (!shopData) {
        try {
          if (order.shopId) {
            shopData = await offlineDB.cached_shop_profile.get(order.shopId);
          }
          if (!shopData) {
            const cachedProfiles = await offlineDB.cached_shop_profile.toArray();
            if (cachedProfiles.length > 0) {
              shopData = (order.shopId ? cachedProfiles.find((p) => p.id === order.shopId) : null) || cachedProfiles[0];
            }
          }
        } catch (dexieErr) {
          console.warn("[OrdersWhatsAppAction] IndexedDB fallback read error:", dexieErr);
        }
      }

      const targetShopId = shopData?.id || order.shopId;
      const targetShopSettings = shopData?.settings || {};

      // 2. Resolve Template Config
      const templateConfig =
        targetShopSettings?.whatsappTemplates?.[templateKey] ||
        shopData?.whatsappTemplates?.[templateKey];

      const isEnabled = templateConfig?.enabled ?? true;
      if (!isEnabled) {
        toast.warning("This notification trigger is currently disabled in Settings.");
        return;
      }

      // 3. Resolve Template Text with Industrial Optical Default Fallback
      const templateText = getWhatsAppTemplateText(
        templateKey,
        targetShopSettings?.whatsappTemplates || shopData?.whatsappTemplates
      );

      // 4. If prescription template, resolve customer optical prescription
      let prescriptionData: any = null;
      if (templateKey === "prescription_sent" && order.customerId) {
        try {
          const rxRes = await getCustomerPrescriptionsAction(order.customerId);
          if (rxRes.success && rxRes.data && rxRes.data.length > 0) {
            prescriptionData = resolveOrderPrescriptionPair(rxRes.data, order.createdAt).metaRx;
          }
        } catch {}
      }

      // Format template variables
      const invoiceUrl = getLivePublicInvoiceUrl(order.invoiceId, typeof window !== "undefined" ? window.location.origin : undefined);

      // Determine the primary booking receipt (Order Form) chronologically
      const receiptsList = order.receipts || [];
      const chronologicalReceipts = [...receiptsList].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      const bookingReceipt = chronologicalReceipts[0] || (order.receiptId ? { id: order.receiptId, receiptNumber: order.orderNumber } : null);
      const primaryReceiptId = bookingReceipt?.id || order.receiptId || order.invoiceId;
      const primaryReceiptNumber = (bookingReceipt as any)?.receiptNumber || order.receipts?.[0]?.receiptNumber || order.orderNumber || "ORDER FORM";
      const orderFormUrl = getLivePublicReceiptUrl(primaryReceiptId, typeof window !== "undefined" ? window.location.origin : undefined);
      const prescriptionUrl = getLivePublicPrescriptionUrl(order.invoiceId, typeof window !== "undefined" ? window.location.origin : undefined);

      const parsedText = parseWhatsAppTemplate(templateText, {
        customer_name: order.customerName || "Valued Customer",
        shop_name: shopData?.name || "Clarity Eyecare",
        phone: shopData?.phone || "+91 74161 06064",
        shop_address: shopData?.address || "",
        order_number: order.orderNumber || "",
        invoice_number: order.invoiceNumber || "",
        receipt_number: primaryReceiptNumber,
        amount: formatCurrency(parseFloat(order.total)),
        amount_paid: formatCurrency(parseFloat(order.amountPaid || "0")),
        balance_due: formatCurrency(parseFloat(order.balanceDue || "0")),
        payment_method: order.paymentMethod ? order.paymentMethod.replace("_", " ") : "CASH",
        fulfillment_status: order.fulfillmentStatus ? order.fulfillmentStatus.replace("_", " ") : "PROCESSING",
        estimated_delivery: safeFormatDateLocale(order.estimatedDelivery, "N/A"),
        invoice_url: templateKey === "prescription_sent" ? prescriptionUrl : invoiceUrl,
        prescription_url: prescriptionUrl,
        order_form_url: orderFormUrl,
        re_sph: prescriptionData?.rightSphere ? String(prescriptionData.rightSphere) : "0.00",
        re_cyl: prescriptionData?.rightCylinder ? String(prescriptionData.rightCylinder) : "0.00",
        re_axis: prescriptionData?.rightAxis ? `${prescriptionData.rightAxis}°` : "-",
        re_add: prescriptionData?.rightAdd ? String(prescriptionData.rightAdd) : "-",
        le_sph: prescriptionData?.leftSphere ? String(prescriptionData.leftSphere) : "0.00",
        le_cyl: prescriptionData?.leftCylinder ? String(prescriptionData.leftCylinder) : "0.00",
        le_axis: prescriptionData?.leftAxis ? `${prescriptionData.leftAxis}°` : "-",
        le_add: prescriptionData?.leftAdd ? String(prescriptionData.leftAdd) : "-",
        pd: prescriptionData?.pd ? String(prescriptionData.pd) : "62",
        doctor_name: prescriptionData?.prescribedBy || "Optometrist",
      });

      // 5. Send message via universal dispatcher
      const res = await sendUniversalWhatsAppMessage(
        {
          phoneNumber,
          messageText: parsedText,
          mediaUrl:
            templateKey === "order_form_sent"
              ? orderFormUrl
              : templateKey === "prescription_sent"
              ? prescriptionUrl
              : invoiceUrl,
          mediaType: "DOCUMENT",
          templateKey,
          recipientName: order.customerName,
          shopId: targetShopId,
          shopSettings: targetShopSettings,
          metadata: {
            orderId: order.id,
            invoiceId: order.invoiceId,
            templateKey,
          },
          showToast: false,
        },
        dispatchWhatsAppMessageAction
      );

      if (res.mode === "desktop_assistant") {
        if (res.isDesktopOnline) {
          toast.success("Sent directly via Optical Manager Tool! ✓");
        } else {
          toast.success("Message queued in Optical Manager Tool! (Sent on reconnect)");
        }
      } else if (res.mode === "official_api") {
        toast.success("Dispatched via WhatsApp Official Cloud API! ✓");
      } else {
        toast.success("WhatsApp message opened in browser!");
      }
    } catch (err) {
      console.warn("[OrdersWhatsAppAction] Error:", err);
      toast.error("Failed to send WhatsApp message. Falling back to browser...");
      try {
        openWhatsAppChat(phoneNumber, `Hello ${order.customerName}, details for your order ${order.orderNumber}: ${window.location.origin}/share/invoice/${order.invoiceId}`);
      } catch {}
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="relative inline-flex items-center" onClick={(e) => e.stopPropagation()}>
      {/* Primary WhatsApp Quick Action Button */}
      <button
        type="button"
        disabled={isSending}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen(!isOpen);
        }}
        className={`h-7 w-7 rounded-lg flex items-center justify-center transition-all cursor-pointer border ${
          isOpen
            ? "bg-emerald-600 text-white border-emerald-600 shadow-xs scale-105"
            : "bg-emerald-50/80 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-900 border-emerald-200/70 shadow-xs hover:scale-105"
        } ${isSending ? "opacity-60 cursor-not-allowed" : ""}`}
        title="WhatsApp Customer (Send Order Form, Invoice, Prescription, Reminder)"
      >
        {isSending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <WhatsAppIcon className="h-3.5 w-3.5" />
        )}
      </button>

      {/* Popover Dropdown */}
      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={(e) => {
              e.stopPropagation();
              setIsOpen(false);
            }}
          />

          <div
            className="absolute right-0 top-full mt-1.5 w-64 bg-white rounded-xl border border-slate-200/90 shadow-xl p-2 z-50 animate-in fade-in-50 zoom-in-95 text-left select-none"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-2.5 py-1.5 border-b border-slate-100 mb-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                  <WhatsAppIcon className="h-3 w-3 text-emerald-600" /> Send WhatsApp
                </span>
                <span className="text-[9px] font-bold text-slate-500">
                  {order.orderNumber}
                </span>
              </div>
              <p className="text-[11px] font-bold text-slate-800 truncate mt-0.5">
                {order.customerName}
                {order.customerPhone ? (
                  <span className="text-[10px] font-normal text-slate-500 ml-1 font-mono">
                    ({order.customerPhone})
                  </span>
                ) : null}
              </p>
            </div>

            {/* Menu Options */}
            <div className="space-y-0.5">
              {/* 1. Send Order Form */}
              <button
                type="button"
                onClick={() => handleSelectTemplate("order_form_sent")}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-50/70 text-slate-700 hover:text-emerald-900 flex items-center justify-between transition-colors group cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <div className="p-1 rounded-md bg-blue-50 text-[#0a52c3] group-hover:bg-blue-100">
                    <FileText className="h-3 w-3" />
                  </div>
                  <div>
                    <p className="text-xs font-bold leading-tight">Send Order Form</p>
                    <p className="text-[9px] text-slate-400 font-medium">Booking & Rx confirmation</p>
                  </div>
                </div>
                <Send className="h-3 w-3 text-slate-350 group-hover:text-emerald-600 transition-colors" />
              </button>

              {/* 2. Send Tax Invoice - ONLY when invoice is generated (upon full payment / settlement) */}
              {isFullyPaid && (
                <button
                  type="button"
                  onClick={() => handleSelectTemplate("invoice_sent")}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-50/70 text-slate-700 hover:text-emerald-900 flex items-center justify-between transition-colors group cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <div className="p-1 rounded-md bg-emerald-50 text-emerald-700 group-hover:bg-emerald-100">
                      <FileCheck className="h-3 w-3" />
                    </div>
                    <div>
                      <p className="text-xs font-bold leading-tight">Send Tax Invoice</p>
                      <p className="text-[9px] text-slate-400 font-medium">Digital PDF bill link</p>
                    </div>
                  </div>
                  <Send className="h-3 w-3 text-slate-350 group-hover:text-emerald-600 transition-colors" />
                </button>
              )}

              {/* 3. Send Eye Prescription */}
              <button
                type="button"
                onClick={() => handleSelectTemplate("prescription_sent")}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-50/70 text-slate-700 hover:text-emerald-900 flex items-center justify-between transition-colors group cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <div className="p-1 rounded-md bg-indigo-50 text-indigo-700 group-hover:bg-indigo-100">
                    <Eye className="h-3 w-3" />
                  </div>
                  <div>
                    <p className="text-xs font-bold leading-tight">Send Prescription</p>
                    <p className="text-[9px] text-slate-400 font-medium">RE/LE powers & PD details</p>
                  </div>
                </div>
                <Send className="h-3 w-3 text-slate-350 group-hover:text-emerald-600 transition-colors" />
              </button>

              {/* 4. Ready for Pickup */}
              <button
                type="button"
                onClick={() => handleSelectTemplate("order_complete")}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-50/70 text-slate-700 hover:text-emerald-900 flex items-center justify-between transition-colors group cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <div className="p-1 rounded-md bg-teal-50 text-teal-700 group-hover:bg-teal-100">
                    <CheckCircle2 className="h-3 w-3" />
                  </div>
                  <div>
                    <p className="text-xs font-bold leading-tight">Ready for Pickup</p>
                    <p className="text-[9px] text-slate-400 font-medium">Spectacles ready in-store</p>
                  </div>
                </div>
                <Send className="h-3 w-3 text-slate-350 group-hover:text-emerald-600 transition-colors" />
              </button>

              {/* 5. Payment Reminder (Highlighted if balanceDue > 0) */}
              <button
                type="button"
                onClick={() => handleSelectTemplate("payment_reminder")}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between transition-colors group cursor-pointer ${
                  parseFloat(order.balanceDue) > 0
                    ? "bg-rose-50/50 hover:bg-rose-100/60 text-rose-900 border border-rose-100"
                    : "hover:bg-emerald-50/70 text-slate-700 hover:text-emerald-900"
                }`}
              >
                <div className="flex items-center gap-2">
                  <div className={`p-1 rounded-md ${parseFloat(order.balanceDue) > 0 ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600"}`}>
                    <DollarSign className="h-3 w-3" />
                  </div>
                  <div>
                    <p className="text-xs font-bold leading-tight">Payment Reminder</p>
                    <p className="text-[9px] text-slate-500 font-medium">
                      {parseFloat(order.balanceDue) > 0
                        ? `Dues: ${formatCurrency(parseFloat(order.balanceDue))}`
                        : "No dues pending"}
                    </p>
                  </div>
                </div>
                <Send className="h-3 w-3 text-slate-350 group-hover:text-emerald-600 transition-colors" />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Fallback Missing Phone Modal */}
      <WhatsAppPhonePromptModal
        isOpen={showPhoneModal}
        customerName={order.customerName}
        canSaveToProfile={Boolean(order.customerId)}
        isSubmitting={isSavingPhone}
        onClose={() => {
          setShowPhoneModal(false);
          setPendingTemplateKey(null);
        }}
        onConfirm={handlePhoneConfirm}
      />
    </div>
  );
}
