"use client";

import { useState, useTransition, useEffect } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { X, Calendar, AlertTriangle, Mail, Loader2, ChevronDown, PhoneCall, RefreshCw, UploadCloud, Glasses, ArrowRight } from "lucide-react";
import { hasLensProductInOrder } from "@/lib/lens-fitting-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { OrderItem } from "@/services/order.service";
import {
  updateOrderStatusAction,
  generateFullPaymentInvoiceAction,
  sendRescheduledDeliveryEmailAction,
  recordPartialPaymentAction,
  settleDuesWithDiscountAction,
} from "@/actions/order.actions";
import { updateCustomerPhoneAction } from "@/actions/customer.actions";
import { getShopSettingsAction } from "@/actions/shop-settings.actions";
import { parseWhatsAppTemplate, openWhatsAppChat, sendUniversalWhatsAppMessage } from "@/utils/whatsapp-parser";
import { getWhatsAppTemplateText } from "@/utils/whatsapp-templates";
import { formatCurrency } from "@/lib/utils";
import { safeFormatDateLocale } from "@/lib/invoice-helpers";
import { dispatchWhatsAppMessageAction } from "@/actions/desktop-wa.actions";
import { offlineDB } from "@/lib/offline/db";
import { enqueueOfflineMutation } from "@/lib/offline/mutation-queue";
import {
  syncOfflineInvoices,
  updateOfflineQueuedInvoice,
  type OfflineQueueInvoiceUpdateInput,
} from "@/lib/offline/invoice-queue";
import { getLivePublicInvoiceUrl, getLivePublicReceiptUrl, getLivePublicPrescriptionUrl } from "@/lib/gst-utils";

interface QuickEditModalProps {
  order: OrderItem;
  isOpen: boolean;
  onClose: () => void;
}

export function QuickEditModal({ order, isOpen, onClose }: QuickEditModalProps) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [isEmailPending, startEmailTransition] = useTransition();
  const [isInvoicePending, startInvoiceTransition] = useTransition();
  const [isOfflineSyncing, setIsOfflineSyncing] = useState(false);

  // Helper to resolve active shopId
  const getActiveShopId = async (): Promise<string> => {
    try {
      const saved = localStorage.getItem("om_active_shop_id");
      if (saved) return saved;
      const meta = await offlineDB.sync_metadata.get("active_shop_id");
      if (meta?.value) return meta.value;
      const profiles = await offlineDB.cached_shop_profile.toArray();
      if (profiles.length > 0) return profiles[0].id;
    } catch {}
    return "";
  };

  /**
   * Shared handler for updating an un-synced offline queued bill directly in IndexedDB
   * and immediately pushing to Cloud when connected (prevents "Invoice not found or unauthorized.").
   */
  const applyOfflineQueueAction = async (
    updates: OfflineQueueInvoiceUpdateInput,
    localSuccessMessage: string
  ) => {
    const queueId = order.queueId || order.id;
    const res = await updateOfflineQueuedInvoice(queueId, updates);
    if (!res.success) {
      toast.error(res.message);
      return;
    }

    const isDeviceOnline = typeof navigator !== "undefined" && navigator.onLine;
    if (isDeviceOnline) {
      const shopId = await getActiveShopId();
      const syncRes = await syncOfflineInvoices(shopId, queueId);
      const itemRes = syncRes.results?.find((r: any) => r.offlineQueueId === queueId);
      if (itemRes?.success && itemRes?.serverInvoiceId) {
        toast.success(`Updated & synced to Cloud as #${itemRes.serverInvoiceNumber || "Invoice"}!`);
        router.refresh();
        onClose();
        router.push(`/shop/invoices/${itemRes.serverInvoiceId}`);
        return;
      }
      if (itemRes && !itemRes.success && itemRes.error) {
        toast.warning(`${localSuccessMessage} (Sync pending: ${itemRes.error})`);
        onClose();
        return;
      }
    }

    toast.success(localSuccessMessage);
    onClose();
  };

  const handleManualSyncOffline = async () => {
    if (isOfflineSyncing) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast.error("Device is currently offline. Connect to the internet to push to Cloud.");
      return;
    }

    const queueId = order.queueId || order.id;
    setIsOfflineSyncing(true);
    const syncToast = toast.loading("Syncing queued invoice to Cloud...");
    try {
      const shopId = await getActiveShopId();
      const syncRes = await syncOfflineInvoices(shopId, queueId);
      const itemRes = syncRes.results?.find((r: any) => r.offlineQueueId === queueId);
      if (itemRes?.success || syncRes.syncedCount > 0) {
        toast.success(`Synced to Cloud as #${itemRes?.serverInvoiceNumber || "Invoice"}!`, { id: syncToast });
        router.refresh();
        onClose();
      } else {
        const errMsg = itemRes?.error || "Sync failed. Check network or invoice fields.";
        toast.error(errMsg, { id: syncToast });
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to sync invoice.", { id: syncToast });
    } finally {
      setIsOfflineSyncing(false);
    }
  };

  // Get current date string in local YYYY-MM-DD
  const todayStr = new Date().toISOString().split("T")[0];

  // Component local states
  const isPaidInitially = parseFloat(order.balanceDue) === 0;
  const [paymentStatus, setPaymentStatus] = useState<
    "PAID" | "PARTIALLY_PAID" | "RECORD_PARTIAL_PAYMENT" | "SETTLE_WITH_DISCOUNT"
  >(isPaidInitially ? "PAID" : "PARTIALLY_PAID");

  const [paymentMethod, setPaymentMethod] = useState<
    "CASH" | "CARD" | "UPI" | "BANK_TRANSFER"
  >(
    (order.paymentMethod as "CASH" | "CARD" | "UPI" | "BANK_TRANSFER") || "CASH"
  );

  const [fulfillmentStatus, setFulfillmentStatus] = useState<
    "PROCESSING" | "READY" | "DELIVERED" | "ON_HOLD"
  >(
    (order.fulfillmentStatus as
      | "PROCESSING"
      | "READY"
      | "DELIVERED"
      | "ON_HOLD") || "PROCESSING"
  );

  const [estimatedDelivery, setEstimatedDelivery] = useState<string>(
    order.estimatedDelivery ? order.estimatedDelivery.split("T")[0] : ""
  );

  const [partialAmount, setPartialAmount] = useState<string>("");
  const [settleAmountReceived, setSettleAmountReceived] = useState<string>("");
  const [settleDiscount, setSettleDiscount] = useState<string>("0");
  const [paymentReference, setPaymentReference] = useState<string>("");
  const [paymentDate, setPaymentDate] = useState<string>(todayStr);
  const [livePayment, setLivePayment] = useState({
    amountPaid: order.amountPaid || "0",
    balanceDue: order.balanceDue || "0",
    total: order.total || "0",
    paymentMethod: order.paymentMethod || "CASH",
    receiptId: (order.receiptId || null) as string | null,
    isPaid: (parseFloat(order.balanceDue || "0") || 0) <= 0,
  });

  // Phone input modal state for orders missing a phone number
  const [showPhonePrompt, setShowPhonePrompt] = useState(false);
  const [inputPhone, setInputPhone] = useState("");
  const [whatsappTemplateKey, setWhatsappTemplateKey] = useState<
    "invoice_sent" | "order_complete" | "delivery_sent" | "delivery_delay" | null
  >(null);

  const balanceDueNum = parseFloat(livePayment.balanceDue) || 0;

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!isOpen || !mounted) return null;

  // Delayed Check
  const isCurrentlyDelayed =
    fulfillmentStatus !== "DELIVERED" &&
    estimatedDelivery &&
    estimatedDelivery < todayStr;
  const isDelayed = isCurrentlyDelayed;

  // Date changed check
  const isDateChanged = estimatedDelivery !== (order.estimatedDelivery || "");

  // Custom WhatsApp icon component
  const WhatsAppIcon = () => (
    <svg
      className="w-4 h-4 fill-current shrink-0"
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.513 2.262 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.502-5.724-1.455L0 24zm6.59-4.846c1.6.95 3.188 1.449 4.625 1.451 5.48-.002 9.932-4.448 9.935-9.923.001-2.652-1.03-5.143-2.905-7.018C16.426 1.79 13.931.758 11.28.758c-5.478 0-9.93 4.447-9.934 9.925-.001 1.84.482 3.633 1.4 5.207L1.687 22.3l6.59-1.737zM18.82 15.09c-.317-.159-1.88-.93-2.171-1.036-.29-.105-.503-.158-.714.159-.211.318-.82 1.036-1.006 1.248-.185.213-.37.24-.688.082-1.815-.91-2.997-1.615-4.14-3.582-.28-.487.323-.452.923-1.65.1-.2.05-.375-.025-.533-.075-.16-.625-1.507-.856-2.07-.225-.544-.452-.47-.62-.478-.153-.008-.33-.008-.507-.008-.178 0-.468.067-.714.34-.246.273-.94.92-.94 2.247 0 1.327.962 2.607 1.096 2.785.134.178 1.895 2.898 4.59 4.067.64.278 1.14.444 1.53.567.644.205 1.23.176 1.693.107.518-.077 1.58-.646 1.802-1.24.22-.593.22-1.102.155-1.21-.065-.108-.24-.159-.556-.32z" />
    </svg>
  );

  const triggerWhatsAppRedirect = async (
    key: "invoice_sent" | "order_complete" | "delivery_sent" | "delivery_delay",
    targetPhone: string,
    overridePayment?: {
      total: string;
      amountPaid: string;
      balanceDue: string;
      paymentMethod: string;
      receiptId: string | null;
    }
  ) => {
    try {
      // 1. Try to read shop profile and templates from offlineDB first
      let shopData: any = null;
      try {
        const cachedProfiles = await offlineDB.cached_shop_profile.toArray();
        if (cachedProfiles.length > 0) {
          shopData = cachedProfiles[0];
        }
      } catch {}

      // 2. If online and not found, try server action
      if (!shopData && typeof navigator !== "undefined" && navigator.onLine) {
        try {
          const settingsRes = await getShopSettingsAction();
          if (settingsRes.success && settingsRes.data) {
            shopData = settingsRes.data;
          }
        } catch {}
      }

      const templateConfig =
        shopData?.settings?.whatsappTemplates?.[key] || shopData?.whatsappTemplates?.[key];
      const isEnabled = templateConfig?.enabled ?? true;

      if (!isEnabled) {
        toast.warning(`Notification template for "${key}" is disabled.`);
        return;
      }

      const templateText = getWhatsAppTemplateText(
        key,
        shopData?.settings?.whatsappTemplates || shopData?.whatsappTemplates
      );

      const parsedText = parseWhatsAppTemplate(templateText, {
        customer_name: order.customerName || "Valued Customer",
        shop_name: shopData?.name || "Clarity Eyecare",
        phone: shopData?.phone || "+91 74161 06064",
        shop_address: shopData?.address || "",
        order_number: order.orderNumber || "",
        invoice_number: order.invoiceNumber || "",
        amount: formatCurrency(parseFloat((overridePayment?.total ?? livePayment.total) || "0")),
        amount_paid: formatCurrency(parseFloat((overridePayment?.amountPaid ?? livePayment.amountPaid) || "0")),
        balance_due: formatCurrency(parseFloat((overridePayment?.balanceDue ?? livePayment.balanceDue) || "0")),
        payment_method: (overridePayment?.paymentMethod ?? livePayment.paymentMethod) ? (overridePayment?.paymentMethod ?? livePayment.paymentMethod).replace("_", " ") : "CASH",
        fulfillment_status: fulfillmentStatus ? fulfillmentStatus.replace("_", " ") : "PROCESSING",
        estimated_delivery: safeFormatDateLocale(estimatedDelivery, "N/A"),
        invoice_url: (key as string) === "prescription_sent" ? getLivePublicPrescriptionUrl(order.invoiceId, typeof window !== "undefined" ? window.location.origin : undefined) : getLivePublicInvoiceUrl(order.invoiceId, typeof window !== "undefined" ? window.location.origin : undefined),
        order_form_url: getLivePublicReceiptUrl((overridePayment?.receiptId ?? livePayment.receiptId) || order.invoiceId, typeof window !== "undefined" ? window.location.origin : undefined),
        prescription_url: getLivePublicPrescriptionUrl(order.invoiceId, typeof window !== "undefined" ? window.location.origin : undefined),
      });

      const orderFormUrl = getLivePublicReceiptUrl((overridePayment?.receiptId ?? livePayment.receiptId) || order.invoiceId, typeof window !== "undefined" ? window.location.origin : undefined);
      const invoiceUrl = getLivePublicInvoiceUrl(order.invoiceId, typeof window !== "undefined" ? window.location.origin : undefined);

      const res = await sendUniversalWhatsAppMessage(
        {
          phoneNumber: targetPhone,
          messageText: parsedText,
          mediaUrl: (key as string) === "order_form_sent" ? orderFormUrl : (key as string) === "prescription_sent" ? getLivePublicPrescriptionUrl(order.invoiceId, typeof window !== "undefined" ? window.location.origin : undefined) : invoiceUrl,
          mediaType: "DOCUMENT",
          templateKey: key,
          recipientName: order.customerName,
          shopId: shopData?.id,
          shopSettings: shopData?.settings,
          metadata: {
            orderId: order.id,
            invoiceId: order.invoiceId,
            templateKey: key,
          },
          showToast: false,
        },
        dispatchWhatsAppMessageAction
      );

      if (res.mode === "desktop_assistant") {
        if (res.isDesktopOnline) {
          toast.success("Sent directly via Optical Manager Tool! ✓");
        } else {
          toast.success("Message queued in Optical Manager Tool! (Will send on reconnect)");
        }
      } else {
        toast.success("WhatsApp message opened in browser!");
      }
    } catch (error) {
      toast.error("Failed to trigger WhatsApp message.");
    }
  };

  const handleSendWhatsApp = async (key: "invoice_sent" | "order_complete" | "delivery_sent" | "delivery_delay") => {
    if (order.isOfflinePending) {
      toast.warning("Please sync this offline bill to Cloud first so public customer document links work.");
      return;
    }

    let freshPaymentOverride:
      | {
          total: string;
          amountPaid: string;
          balanceDue: string;
          paymentMethod: string;
          receiptId: string | null;
        }
      | undefined;

    if (key === "invoice_sent" && paymentStatus === "PAID" && !livePayment.isPaid) {
      const res = await generateFullPaymentInvoiceAction(order.invoiceId, {
        paymentMethod,
        transactionId: paymentReference || undefined,
        paymentDate,
      });
      if (!res.success) {
        toast.error(res.message || "Failed to update payment before sending invoice.");
        return;
      }
      if (res.updatedPayment) {
        await syncLocalPaymentCache(res.updatedPayment);
        freshPaymentOverride = {
          total: livePayment.total,
          amountPaid: res.updatedPayment.amountPaid,
          balanceDue: res.updatedPayment.balanceDue,
          paymentMethod: res.updatedPayment.paymentMethod,
          receiptId: res.updatedPayment.receiptId,
        };
      }
      router.refresh();
    }

    setWhatsappTemplateKey(key);
    const hasPhone = order.customerPhone && order.customerPhone.trim().length >= 10;
    if (hasPhone) {
      triggerWhatsAppRedirect(key, order.customerPhone!, freshPaymentOverride);
    } else {
      setInputPhone("");
      setShowPhonePrompt(true);
    }
  };

  const handleConfirmPhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputPhone.trim() || inputPhone.trim().length < 10) {
      toast.error("Please enter a valid WhatsApp phone number (minimum 10 digits).");
      return;
    }

    startTransition(async () => {
      const isOnline = typeof navigator !== "undefined" && navigator.onLine;
      if (!isOnline) {
        try {
          if (order.customerId) {
            await offlineDB.cached_customers.update(order.customerId, { phone: inputPhone.trim() });
          }
          toast.success("Patient phone number updated locally (Offline mode).");
          setShowPhonePrompt(false);
          if (whatsappTemplateKey) {
            triggerWhatsAppRedirect(whatsappTemplateKey, inputPhone.trim());
          }
          return;
        } catch {}
      }

      const res = await updateCustomerPhoneAction(order.customerId, inputPhone.trim());
      if (res.success) {
        toast.success(res.message);
        setShowPhonePrompt(false);
        router.refresh();
        if (whatsappTemplateKey) {
          triggerWhatsAppRedirect(whatsappTemplateKey, inputPhone.trim());
        }
      } else {
        toast.error(res.message || "Failed to update phone number.");
      }
    });
  };

  // Handle Save (Delivery Status & Date) with offline fallback
  const handleSaveDeliveryDetails = () => {
    startTransition(async () => {
      if (order.isOfflinePending) {
        await applyOfflineQueueAction(
          {
            fulfillmentStatus,
            estimatedDelivery: estimatedDelivery || null,
          },
          "Delivery details updated on offline bill."
        );
        return;
      }

      const isOnline = typeof navigator !== "undefined" && navigator.onLine;
      if (!isOnline) {
        try {
          const shopId = await getActiveShopId();
          try {
            await offlineDB.cached_orders.update(order.id, {
              status: fulfillmentStatus as any,
              deliveryDate: estimatedDelivery || null,
            });
            await offlineDB.cached_invoices.update(order.invoiceId, {
              fulfillmentStatus,
              estimatedDelivery: estimatedDelivery || null,
            });
          } catch {}

          await enqueueOfflineMutation(shopId, "ORDER_STATUS_UPDATE", {
            invoiceId: order.invoiceId,
            fulfillmentStatus,
            estimatedDelivery: estimatedDelivery || null,
          });

          toast.success("Delivery details saved locally (Offline mode). Changes will sync to cloud when online.");
          onClose();
          return;
        } catch (localErr: any) {
          toast.error("Failed to save changes locally: " + (localErr.message || "Unknown error"));
          return;
        }
      }

      try {
        const res = await updateOrderStatusAction(order.invoiceId, {
          fulfillmentStatus,
          estimatedDelivery: estimatedDelivery || null,
        });

        if (res.success) {
          toast.success(res.message);
          router.refresh();
          onClose();
        } else {
          toast.error(res.message);
        }
      } catch (err: any) {
        try {
          const shopId = await getActiveShopId();
          await offlineDB.cached_orders.update(order.id, {
            status: fulfillmentStatus as any,
            deliveryDate: estimatedDelivery || null,
          });
          await enqueueOfflineMutation(shopId, "ORDER_STATUS_UPDATE", {
            invoiceId: order.invoiceId,
            fulfillmentStatus,
            estimatedDelivery: estimatedDelivery || null,
          });
          toast.success("Network dropped: Delivery details saved locally and queued for sync.");
          onClose();
        } catch {
          toast.error(err.message || "An error occurred while saving changes.");
        }
      }
    });
  };

  // Handle Send Email
  const handleSendEmail = () => {
    if (order.isOfflinePending) {
      toast.warning("Please sync this offline bill to Cloud before sending delivery email alerts.");
      return;
    }
    if (!order.customerEmail) {
      toast.warning("No registered email found for this patient");
      return;
    }

    startEmailTransition(async () => {
      try {
        const res = await sendRescheduledDeliveryEmailAction(
          order.invoiceId,
          estimatedDelivery
        );
        if (res.success) {
          toast.success(res.message);
        } else {
          toast.error(res.message);
        }
      } catch (err: any) {
        toast.error(err.message || "Failed to send notification email.");
      }
    });
  };

  const syncLocalPaymentCache = async (updated: {
    amountPaid: string;
    balanceDue: string;
    total?: string;
    paymentMethod: string;
    receiptId?: string | null;
    status: string;
  }) => {
    setLivePayment((prev) => ({
      amountPaid: updated.amountPaid,
      balanceDue: updated.balanceDue,
      total: updated.total ?? prev.total,
      paymentMethod: updated.paymentMethod,
      receiptId: updated.receiptId ?? prev.receiptId,
      isPaid: (parseFloat(updated.balanceDue) || 0) <= 0,
    }));
    try {
      await offlineDB.cached_orders.update(order.id, {
        paidAmount: updated.amountPaid,
        dueAmount: updated.balanceDue,
        paymentStatus: (parseFloat(updated.balanceDue) || 0) <= 0 ? "PAID" : "PARTIALLY_PAID",
      });
      await offlineDB.cached_invoices.update(order.invoiceId, {
        amountPaid: updated.amountPaid,
        balanceDue: updated.balanceDue,
        status: updated.status,
      });
    } catch {}
  };

  // Handle Generate Invoice (Full Payment)
  const handleGenerateInvoice = () => {
    startInvoiceTransition(async () => {
      if (order.isOfflinePending) {
        const currentPaid = parseFloat(livePayment.amountPaid || "0") || 0;
        const fullPaidTotal = currentPaid + balanceDueNum;
        await applyOfflineQueueAction(
          {
            paymentMethod,
            amountPaid: fullPaidTotal,
            balanceDue: 0,
            transactionId: paymentReference || undefined,
          },
          "Full payment recorded on offline bill. Will sync to Cloud when connected."
        );
        return;
      }

      try {
        const res = await generateFullPaymentInvoiceAction(order.invoiceId, {
          paymentMethod,
          transactionId: paymentReference || undefined,
          paymentDate,
        });

        if (res.success) {
          if (res.updatedPayment) {
            await syncLocalPaymentCache(res.updatedPayment);
          }
          toast.success(res.message);
          router.refresh();
          if (res.redirectUrl) {
            onClose();
            router.push(res.redirectUrl);
          }
        } else {
          toast.error(res.message);
        }
      } catch (err: any) {
        toast.error(err.message || "Failed to process full payment.");
      }
    });
  };

  // Handle Recording Partial Payment / Deposit
  const handleRecordPartialPayment = () => {
    const amount = parseFloat(partialAmount);
    if (isNaN(amount) || amount <= 0) {
      toast.error("Please enter a valid partial payment amount (e.g. ₹500).");
      return;
    }
    if (amount > balanceDueNum + 0.01) {
      toast.error(`Payment amount (₹${amount.toFixed(2)}) cannot exceed remaining balance due (₹${balanceDueNum.toFixed(2)}).`);
      return;
    }

    startInvoiceTransition(async () => {
      const isOnline = typeof navigator !== "undefined" && navigator.onLine;
      const currentPaid = parseFloat(order.amountPaid || "0");
      const newAmountPaid = (currentPaid + amount).toFixed(2);
      const newBalanceDue = Math.max(0, balanceDueNum - amount).toFixed(2);

      if (order.isOfflinePending) {
        await applyOfflineQueueAction(
          {
            paymentMethod,
            amountPaid: currentPaid + amount,
            balanceDue: Math.max(0, balanceDueNum - amount),
            transactionId: paymentReference || undefined,
          },
          `Partial payment of ₹${amount.toFixed(2)} saved on offline bill.`
        );
        return;
      }

      if (!isOnline) {
        try {
          const shopId = await getActiveShopId();
          try {
            await offlineDB.cached_orders.update(order.id, {
              paidAmount: newAmountPaid,
              dueAmount: newBalanceDue,
              paymentStatus: parseFloat(newBalanceDue) <= 0 ? "PAID" : "PARTIALLY_PAID",
            });
            await offlineDB.cached_invoices.update(order.invoiceId, {
              amountPaid: newAmountPaid,
              balanceDue: newBalanceDue,
              status: parseFloat(newBalanceDue) <= 0 ? "PAID" : "PENDING",
            });
          } catch {}

          await enqueueOfflineMutation(shopId, "ORDER_PAYMENT_RECORD", {
            invoiceId: order.invoiceId,
            amountPaid: amount,
            paymentMethod,
            transactionId: paymentReference || undefined,
          });

          toast.success(`Partial payment of ₹${amount.toFixed(2)} recorded locally. Will sync to cloud when online.`);
          onClose();
          return;
        } catch (localErr: any) {
          toast.error("Failed to record offline payment: " + (localErr.message || "Unknown error"));
          return;
        }
      }

      try {
        const res = await recordPartialPaymentAction(order.invoiceId, {
          amountPaid: amount,
          paymentMethod,
          transactionId: paymentReference || undefined,
          paymentDate,
        });

        if (res.success) {
          if (res.updatedPayment) {
            await syncLocalPaymentCache(res.updatedPayment);
          }
          toast.success(res.message);
          router.refresh();
          onClose();
          if (res.redirectUrl) {
            router.push(res.redirectUrl);
          }
        } else {
          toast.error(res.message);
        }
      } catch (err: any) {
        try {
          const shopId = await getActiveShopId();
          await offlineDB.cached_orders.update(order.id, {
            paidAmount: newAmountPaid,
            dueAmount: newBalanceDue,
            paymentStatus: parseFloat(newBalanceDue) <= 0 ? "PAID" : "PARTIALLY_PAID",
          });
          await enqueueOfflineMutation(shopId, "ORDER_PAYMENT_RECORD", {
            invoiceId: order.invoiceId,
            amountPaid: amount,
            paymentMethod,
            transactionId: paymentReference || undefined,
          });
          toast.success("Network dropped: Payment recorded locally and queued for sync.");
          onClose();
        } catch {
          toast.error(err.message || "Failed to record partial payment.");
        }
      }
    });
  };

  // Synchronized inputs for Settle with Discount
  const handleSettleAmountChange = (val: string) => {
    setSettleAmountReceived(val);
    const num = parseFloat(val);
    if (!isNaN(num) && num >= 0 && num <= balanceDueNum) {
      setSettleDiscount((balanceDueNum - num).toFixed(2));
    }
  };

  const handleSettleDiscountChange = (val: string) => {
    setSettleDiscount(val);
    const disc = parseFloat(val);
    if (!isNaN(disc) && disc >= 0 && disc <= balanceDueNum) {
      setSettleAmountReceived((balanceDueNum - disc).toFixed(2));
    }
  };

  // Handle Settlement with Discount
  const handleSettleWithDiscount = () => {
    const amtRec = parseFloat(settleAmountReceived) || 0;
    const disc = parseFloat(settleDiscount) || 0;

    if (amtRec < 0 || disc < 0) {
      toast.error("Amount received and discount must be positive numbers.");
      return;
    }

    const totalSettled = amtRec + disc;
    if (Math.abs(totalSettled - balanceDueNum) > 0.05) {
      toast.error(`Total settlement (₹${amtRec.toFixed(2)} paid + ₹${disc.toFixed(2)} discount = ₹${totalSettled.toFixed(2)}) must equal balance due (₹${balanceDueNum.toFixed(2)}).`);
      return;
    }

    startInvoiceTransition(async () => {
      const isOnline = typeof navigator !== "undefined" && navigator.onLine;
      const currentPaid = parseFloat(order.amountPaid || "0");
      const newAmountPaid = (currentPaid + amtRec).toFixed(2);

      if (order.isOfflinePending) {
        await applyOfflineQueueAction(
          {
            paymentMethod,
            amountPaid: currentPaid + amtRec,
            additionalDiscountIncrement: disc,
            balanceDue: 0,
            transactionId: paymentReference || undefined,
          },
          `Offline invoice settled locally (₹${amtRec.toFixed(2)} paid, ₹${disc.toFixed(2)} discount).`
        );
        return;
      }

      if (!isOnline) {
        try {
          const shopId = await getActiveShopId();
          try {
            await offlineDB.cached_orders.update(order.id, {
              paidAmount: newAmountPaid,
              dueAmount: "0.00",
              paymentStatus: "PAID",
            });
            await offlineDB.cached_invoices.update(order.invoiceId, {
              amountPaid: newAmountPaid,
              balanceDue: "0.00",
              status: "PAID",
            });
          } catch {}

          await enqueueOfflineMutation(shopId, "ORDER_SETTLE_DUES", {
            invoiceId: order.invoiceId,
            amountReceived: amtRec,
            discountAmount: disc,
            paymentMethod,
            transactionId: paymentReference || undefined,
          });

          toast.success(`Invoice settled locally (₹${amtRec.toFixed(2)} paid, ₹${disc.toFixed(2)} discount). Will sync when online.`);
          onClose();
          return;
        } catch (localErr: any) {
          toast.error("Failed to settle dues locally: " + (localErr.message || "Unknown error"));
          return;
        }
      }

      try {
        const res = await settleDuesWithDiscountAction(order.invoiceId, {
          amountReceived: amtRec,
          discountAmount: disc,
          paymentMethod,
          transactionId: paymentReference || undefined,
          paymentDate,
        });

        if (res.success) {
          if (res.updatedPayment) {
            await syncLocalPaymentCache(res.updatedPayment);
          }
          toast.success(res.message);
          router.refresh();
          onClose();
          if (res.redirectUrl) {
            router.push(res.redirectUrl);
          }
        } else {
          toast.error(res.message);
        }
      } catch (err: any) {
        try {
          const shopId = await getActiveShopId();
          await offlineDB.cached_orders.update(order.id, {
            paidAmount: newAmountPaid,
            dueAmount: "0.00",
            paymentStatus: "PAID",
          });
          await enqueueOfflineMutation(shopId, "ORDER_SETTLE_DUES", {
            invoiceId: order.invoiceId,
            amountReceived: amtRec,
            discountAmount: disc,
            paymentMethod,
            transactionId: paymentReference || undefined,
          });
          toast.success("Network dropped: Dues settled locally and queued for sync.");
          onClose();
        } catch {
          toast.error(err.message || "Failed to settle dues with discount.");
        }
      }
    });
  };

  return createPortal(
    <div className="fixed inset-0 z-55 flex items-center justify-center p-4">
      {/* Overlay */}
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity duration-300 animate-in fade-in"
        onClick={onClose}
      />

      {/* Modal Container (max-w-3xl for side-by-side columns to prevent scrolling) */}
      <div className="bg-white border border-slate-200/80 shadow-2xl rounded-2xl w-full max-w-3xl overflow-hidden relative z-10 flex flex-col scale-100 animate-in fade-in zoom-in-95 duration-200 max-h-[95vh]">
        
        {/* Header Block */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50/90 shrink-0">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2.5">
              <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                Quick Action
              </h3>
              <Badge variant="outline" className="text-[11px] font-extrabold uppercase border-slate-300 text-slate-700 bg-white px-2 py-0.5 rounded-md font-mono">
                {order.orderNumber}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 font-bold">
              Patient: <span className="text-slate-900 font-black">{order.customerName}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 transition-colors border border-transparent hover:border-slate-300 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Offline Queue Status Banner (for un-synced local bills) */}
        {order.isOfflinePending && (
          <div
            className={`px-6 py-3 border-b flex flex-wrap items-center justify-between gap-3 shrink-0 ${
              order.syncStatus === "FAILED"
                ? "bg-rose-50/90 border-rose-200/80 text-rose-900"
                : "bg-blue-50/80 border-blue-200/70 text-slate-800"
            }`}
          >
            <div className="space-y-0.5 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                    order.syncStatus === "FAILED"
                      ? "bg-rose-100 text-rose-700 border-rose-200"
                      : "bg-blue-100 text-[#0a52c3] border-blue-200"
                  }`}
                >
                  {order.syncStatus === "FAILED" ? "Sync Paused" : "Offline Queue"}
                </span>
                <span className="text-xs font-bold">
                  Stored locally on this device — edits update the queued bill directly and sync to Cloud.
                </span>
              </div>
              {order.syncStatus === "FAILED" && order.syncError && (
                <p className="text-[11px] font-semibold text-rose-700 break-words">
                  Sync detail: {order.syncError}
                </p>
              )}
            </div>
            <Button
              type="button"
              onClick={handleManualSyncOffline}
              disabled={isOfflineSyncing || isPending || isInvoicePending}
              className="bg-[#0a52c3] hover:bg-[#0845a8] text-white font-black text-xs h-8 px-3.5 rounded-lg flex items-center gap-1.5 shadow-xs border-none cursor-pointer shrink-0"
            >
              {isOfflineSyncing ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Syncing...
                </>
              ) : (
                <>
                  <UploadCloud className="h-3.5 w-3.5" />
                  Sync to Cloud Now
                </>
              )}
            </Button>
          </div>
        )}

        {/* Content Area */}
        <div className="p-5 overflow-y-auto flex-1 bg-white space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            
            {/* Column 1: Payment Section */}
            <div className="bg-slate-50/80 border border-slate-200/90 p-4 rounded-2xl flex flex-col justify-between space-y-4 shadow-xs">
              <div className="space-y-4">
                {/* Noticeable Section Header */}
                <div className="flex items-center gap-2 pb-2.5 border-b border-slate-200/60">
                  <div className="h-2 w-2 rounded-full bg-[#0a52c3]" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                    Payment Details
                  </h4>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-600">
                      Payment Status
                    </label>
                    <div className="relative">
                      <select
                        disabled={isPaidInitially || isInvoicePending}
                        value={paymentStatus}
                        onChange={(e) => setPaymentStatus(e.target.value as any)}
                        className="w-full h-10 pl-3.5 pr-10 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0a52c3]/20 focus:border-[#0a52c3] transition-all cursor-pointer shadow-sm disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed appearance-none"
                      >
                        <option value="PARTIALLY_PAID">Partially Paid</option>
                        <option value="RECORD_PARTIAL_PAYMENT">Record Partial Payment / Deposit</option>
                        <option value="SETTLE_WITH_DISCOUNT">Settle Dues with Discount</option>
                        <option value="PAID">Paid (Full Balance)</option>
                      </select>
                      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500">
                        <ChevronDown className="h-4 w-4" />
                      </div>
                    </div>
                  </div>

                  {/* 1. Default Partially Paid View */}
                  {paymentStatus === "PARTIALLY_PAID" && !isPaidInitially && (
                    <div className="p-3.5 bg-amber-50/50 border border-amber-200/60 rounded-xl space-y-1.5 animate-in fade-in duration-200">
                      <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                        <span>Current Outstanding Balance:</span>
                        <span className="text-sm font-extrabold text-rose-600">
                          ₹{balanceDueNum.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <p className="text-[11px] font-medium text-slate-500 leading-snug">
                        Select <span className="font-bold text-slate-700">"Record Partial Payment"</span> to add a deposit or <span className="font-bold text-slate-700">"Settle Dues with Discount"</span> to close balance.
                      </p>
                    </div>
                  )}

                  {/* 2. Record Partial Payment View */}
                  {paymentStatus === "RECORD_PARTIAL_PAYMENT" && !isPaidInitially && (
                    <div className="space-y-3 bg-blue-50/30 p-3.5 rounded-xl border border-blue-100/80 animate-in slide-in-from-top-1 duration-200">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-700">
                            New Partial Payment Amount (₹)
                          </label>
                          <span className="text-[10px] font-bold text-slate-400 uppercase">
                            Max: ₹{balanceDueNum.toFixed(2)}
                          </span>
                        </div>
                        <Input
                          type="number"
                          step="0.01"
                          value={partialAmount}
                          onChange={(e) => setPartialAmount(e.target.value)}
                          disabled={isInvoicePending}
                          className="h-10 text-sm font-extrabold text-slate-900 rounded-xl border-slate-200 bg-white"
                        />
                      </div>

                      {/* Remaining Dues Live Indicator */}
                      {partialAmount && !isNaN(parseFloat(partialAmount)) && (
                        <div className="flex items-center justify-between text-xs font-bold px-3 py-2 bg-white rounded-lg border border-slate-200/80">
                          <span className="text-slate-500">Remaining Balance:</span>
                          <span className="font-extrabold text-[#0a52c3]">
                            ₹{Math.max(0, balanceDueNum - (parseFloat(partialAmount) || 0)).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Payment Method
                        </label>
                        <div className="relative">
                          <select
                            disabled={isInvoicePending}
                            value={paymentMethod}
                            onChange={(e) => setPaymentMethod(e.target.value as any)}
                            className="w-full h-10 pl-3.5 pr-10 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0a52c3]/20 focus:border-[#0a52c3] transition-all cursor-pointer shadow-sm appearance-none"
                          >
                            <option value="CASH">Cash</option>
                            <option value="CARD">Card</option>
                            <option value="UPI">UPI</option>
                            <option value="BANK_TRANSFER">Bank Transfer</option>
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500">
                            <ChevronDown className="h-4 w-4" />
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Payment Received Date
                        </label>
                        <input
                          type="date"
                          value={paymentDate}
                          max={todayStr}
                          onChange={(e) => setPaymentDate(e.target.value || todayStr)}
                          disabled={isInvoicePending}
                          className="w-full h-9 px-3 text-xs font-bold text-slate-800 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0a52c3]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Payment Reference / Txn ID
                        </label>
                        <Input
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          disabled={isInvoicePending}
                          className="h-9 text-xs font-semibold rounded-xl border-slate-200 bg-white"
                        />
                      </div>

                      <Button
                        type="button"
                        onClick={handleRecordPartialPayment}
                        disabled={isInvoicePending}
                        className="w-full bg-[#0a52c3] hover:bg-[#004bb5] text-white font-extrabold text-xs h-10 rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition-all border-none cursor-pointer mt-2"
                      >
                        {isInvoicePending ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Recording Payment...
                          </>
                        ) : (
                          "Record Payment & Issue Receipt"
                        )}
                      </Button>
                    </div>
                  )}

                  {/* 3. Settle Dues with Discount View */}
                  {paymentStatus === "SETTLE_WITH_DISCOUNT" && !isPaidInitially && (
                    <div className="space-y-3 bg-emerald-50/30 p-3.5 rounded-xl border border-emerald-100/80 animate-in slide-in-from-top-1 duration-200">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700">
                            Amount Received (₹)
                          </label>
                          <Input
                            type="number"
                            step="0.01"
                            value={settleAmountReceived}
                            onChange={(e) => handleSettleAmountChange(e.target.value)}
                            disabled={isInvoicePending}
                            className="h-10 text-sm font-extrabold text-emerald-800 rounded-xl border-slate-200 bg-white"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700">
                            Discount / Waiver (₹)
                          </label>
                          <Input
                            type="number"
                            step="0.01"
                            value={settleDiscount}
                            onChange={(e) => handleSettleDiscountChange(e.target.value)}
                            disabled={isInvoicePending}
                            className="h-10 text-sm font-extrabold text-rose-700 rounded-xl border-slate-200 bg-white"
                          />
                        </div>
                      </div>

                      {/* Live Settlement Summary */}
                      <div className="text-[11px] font-bold text-slate-600 bg-white p-2.5 rounded-lg border border-slate-200/80 flex items-center justify-between">
                        <span>Settlement Total:</span>
                        <span className="font-black text-slate-900">
                          ₹{(parseFloat(settleAmountReceived) || 0).toFixed(2)} Paid + ₹{(parseFloat(settleDiscount) || 0).toFixed(2)} Disc
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Payment Method
                        </label>
                        <div className="relative">
                          <select
                            disabled={isInvoicePending}
                            value={paymentMethod}
                            onChange={(e) => setPaymentMethod(e.target.value as any)}
                            className="w-full h-10 pl-3.5 pr-10 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0a52c3]/20 focus:border-[#0a52c3] transition-all cursor-pointer shadow-sm appearance-none"
                          >
                            <option value="CASH">Cash</option>
                            <option value="CARD">Card</option>
                            <option value="UPI">UPI</option>
                            <option value="BANK_TRANSFER">Bank Transfer</option>
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500">
                            <ChevronDown className="h-4 w-4" />
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Payment Received Date
                        </label>
                        <input
                          type="date"
                          value={paymentDate}
                          max={todayStr}
                          onChange={(e) => setPaymentDate(e.target.value || todayStr)}
                          disabled={isInvoicePending}
                          className="w-full h-9 px-3 text-xs font-bold text-slate-800 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0a52c3]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Payment Reference / Txn ID
                        </label>
                        <Input
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          disabled={isInvoicePending}
                          className="h-9 text-xs font-semibold rounded-xl border-slate-200 bg-white"
                        />
                      </div>

                      <Button
                        type="button"
                        onClick={handleSettleWithDiscount}
                        disabled={isInvoicePending}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs h-10 rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition-all border-none cursor-pointer mt-2"
                      >
                        {isInvoicePending ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Settling Dues...
                          </>
                        ) : (
                          "Settle Dues & Generate Final Invoice"
                        )}
                      </Button>
                    </div>
                  )}

                  {/* 4. Pay Full Balance View */}
                  {paymentStatus === "PAID" && !isPaidInitially && (
                    <div className="space-y-4 animate-in slide-in-from-top-1 duration-200">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-600">
                          Payment Method
                        </label>
                        <div className="relative">
                          <select
                            disabled={isInvoicePending}
                            value={paymentMethod}
                            onChange={(e) => setPaymentMethod(e.target.value as any)}
                            className="w-full h-10 pl-3.5 pr-10 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0a52c3]/20 focus:border-[#0a52c3] transition-all cursor-pointer shadow-sm appearance-none"
                          >
                            <option value="CASH">Cash</option>
                            <option value="CARD">Card</option>
                            <option value="UPI">UPI</option>
                            <option value="BANK_TRANSFER">Bank Transfer</option>
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500">
                            <ChevronDown className="h-4 w-4" />
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-600">
                          Payment Received Date
                        </label>
                        <input
                          type="date"
                          value={paymentDate}
                          max={todayStr}
                          onChange={(e) => setPaymentDate(e.target.value || todayStr)}
                          disabled={isInvoicePending}
                          className="w-full h-10 px-3 text-sm font-bold text-slate-800 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0a52c3]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-600">
                          Payment Reference
                        </label>
                        <Input
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          disabled={isInvoicePending}
                          className="h-10 text-sm font-semibold rounded-xl border-slate-200 focus-visible:ring-[#0a52c3]/20 focus-visible:border-[#0a52c3]"
                        />
                      </div>

                      <div className="flex items-center justify-between border-t border-slate-200/60 pt-3 mt-2">
                        <div>
                          <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">
                            Balance Due
                          </span>
                          <span className="text-base font-black text-rose-600">
                            ₹{parseFloat(order.balanceDue).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <Button
                          type="button"
                          onClick={handleGenerateInvoice}
                          disabled={isInvoicePending}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs h-10 px-4 rounded-xl flex items-center gap-1.5 shadow-sm transition-colors border-none cursor-pointer"
                        >
                          {isInvoicePending ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Generating...
                            </>
                          ) : (
                            "Generate Invoice"
                          )}
                        </Button>
                      </div>
                    </div>
                  )}

                  {isPaidInitially && (
                    <div className="p-4 bg-emerald-50/45 border border-emerald-100/70 rounded-xl flex items-center gap-3 animate-in fade-in duration-200">
                      <div className="h-6 w-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xs font-black shrink-0">
                        ✓
                      </div>
                      <span className="text-xs font-bold text-emerald-800">
                        This order is fully paid. No pending balance.
                      </span>
                    </div>
                  )}

                  {(paymentStatus === "PAID" || isPaidInitially) && (
                    <Button
                      type="button"
                      onClick={() => handleSendWhatsApp("invoice_sent")}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs h-10 px-4 rounded-xl flex items-center justify-center gap-1.5 shadow-md hover:shadow-lg transition-all border-none cursor-pointer mt-3"
                    >
                      <WhatsAppIcon /> Send Invoice on WhatsApp
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Column 2: Delivery Section */}
            <div className="bg-slate-50/80 border border-slate-200/90 p-4 rounded-2xl flex flex-col justify-between space-y-4 shadow-xs">
              <div className="space-y-4">
                {/* Noticeable Section Header */}
                <div className="flex items-center gap-2 pb-2.5 border-b border-slate-200">
                  <div className="h-2 w-2 rounded-full bg-[#0a52c3]" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                    Fulfillment Details
                  </h4>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-600">
                      Fulfillment Status
                    </label>
                    <div className="relative">
                      <select
                        disabled={isPending}
                        value={fulfillmentStatus}
                        onChange={(e) => setFulfillmentStatus(e.target.value as any)}
                        className="w-full h-10 pl-3.5 pr-10 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0a52c3]/20 focus:border-[#0a52c3] transition-all cursor-pointer shadow-sm appearance-none"
                      >
                        <option value="PROCESSING">In Processing</option>
                        <option value="ON_HOLD">On Hold</option>
                        <option value="READY">Ready for Pickup</option>
                        <option value="DELIVERED">Delivered</option>
                      </select>
                      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500">
                        <ChevronDown className="h-4 w-4" />
                      </div>
                    </div>
                  </div>

                  {/* Delayed Warning Alert (when estimated delivery is in the past) */}
                  {isDelayed && (
                    <div className="bg-rose-50/50 border border-rose-100 rounded-xl p-4 text-rose-900 space-y-3 animate-in fade-in duration-200">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="h-4.5 w-4.5 text-rose-550 shrink-0 mt-0.5 animate-pulse" />
                        <div>
                          <p className="text-xs font-black text-rose-850 uppercase tracking-wider">
                            Delayed Delivery Alert
                          </p>
                          <p className="text-xs text-rose-700 font-bold mt-1 leading-relaxed">
                            Order exceeded its expected delivery date of{" "}
                            <span className="font-extrabold text-rose-900 underline">
                              {order.estimatedDelivery
                                ? new Date(order.estimatedDelivery).toLocaleDateString(
                                    "en-US",
                                    { month: "short", day: "numeric", year: "numeric" }
                                  )
                                : "N/A"}
                            </span>.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-end justify-between gap-3 pt-2.5 border-t border-rose-100/60">
                        <div className="space-y-1.5 flex-1">
                          <label className="text-[10px] font-black uppercase text-rose-700 flex items-center gap-1.5 tracking-wider">
                            <Calendar className="h-4 w-4" /> New Expected Date
                          </label>
                          <input
                            type="date"
                            value={estimatedDelivery}
                            onChange={(e) => setEstimatedDelivery(e.target.value)}
                            className="w-full h-10 px-3 bg-white border border-rose-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0a52c3]/20 focus:border-[#0a52c3] transition-all"
                          />
                        </div>

                        {isDateChanged && (
                          <Button
                            onClick={handleSendEmail}
                            disabled={isEmailPending}
                            className="bg-rose-650 hover:bg-rose-700 text-white font-black text-xs h-10 px-3 rounded-xl flex items-center gap-1 transition-all border-none cursor-pointer"
                          >
                            {isEmailPending ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <>
                                <Mail className="h-3.5 w-3.5" />
                                Email
                              </>
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Standard date selection when not delayed */}
                  {!isDelayed && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-655 flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-[#0a52c3]" /> Expected Delivery Date
                      </label>
                      <div className="flex gap-3 items-center">
                        <input
                          type="date"
                          value={estimatedDelivery}
                          onChange={(e) => setEstimatedDelivery(e.target.value)}
                          disabled={isPending}
                          className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0a52c3]/20 focus:border-[#0a52c3] transition-all"
                        />
                        {isDateChanged && (
                          <Button
                            onClick={handleSendEmail}
                            disabled={isEmailPending}
                            className="bg-[#0a52c3] hover:bg-[#0845a8] text-white font-black text-xs h-10 px-3 rounded-xl flex items-center gap-1 transition-all border-none cursor-pointer shrink-0"
                          >
                            {isEmailPending ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <>
                                <Mail className="h-3.5 w-3.5" />
                                Email
                              </>
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  <Button
                    type="button"
                    onClick={() => {
                      let key: "order_complete" | "delivery_sent" | "delivery_delay" = "delivery_sent";
                      if (fulfillmentStatus === "DELIVERED") {
                        key = "order_complete";
                      } else {
                        const oldDate = order.estimatedDelivery;
                        const isDelay = oldDate && estimatedDelivery > oldDate;
                        key = isDelay ? "delivery_delay" : "delivery_sent";
                      }
                      handleSendWhatsApp(key);
                    }}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs h-10 px-4 rounded-xl flex items-center justify-center gap-1.5 shadow-md hover:shadow-lg transition-all border-none cursor-pointer mt-3"
                  >
                    <WhatsAppIcon /> Send Status Update on WhatsApp
                  </Button>
                </div>
              </div>
            </div>

          </div>

          {/* Dedicated Prominent Lens Fitting Action Card */}
          {(hasLensProductInOrder(order.skus, order.categoryText) || Boolean(order.lensFitting)) && (
            <div className="rounded-2xl border-2 border-indigo-200/90 bg-gradient-to-r from-indigo-50/90 via-blue-50/60 to-white p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
                  <Glasses className="h-5 w-5" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                      Lens Fitting Job Card
                    </h4>
                    {order.lensFitting ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-300 text-[10px] font-extrabold">
                        {order.lensFitting.jobCardNumber} • {order.lensFitting.stageLabel}
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-300 text-[10px] font-extrabold">
                        Not Entered Yet
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-medium text-slate-600">
                    {order.lensFitting
                      ? order.lensFitting.dealerName
                        ? `Lab / Dealer: ${order.lensFitting.dealerName} — Open job card to view or update fitting stages & QC.`
                        : "Job card saved — Open to view or update lab challan, QC checkpoints & delivery status."
                      : "Enter lab dealer, challan number, fitting stages & QC checklist for this lens order."}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                onClick={() => {
                  if (order.isOfflinePending) {
                    toast.warning(
                      order.lensFitting
                        ? "Sync this offline bill to Cloud first to view Lens Fitting."
                        : "Sync this offline bill to Cloud first to enter Lens Fitting."
                    );
                    return;
                  }
                  onClose();
                  router.push(`/shop/orders/${order.invoiceId}/lens-fitting`);
                }}
                disabled={isPending}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs h-10 px-5 rounded-xl flex items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all border-none cursor-pointer shrink-0 hover:scale-[1.01] active:scale-[0.99]"
              >
                <Glasses className="h-4 w-4" />
                {order.lensFitting ? "See Lens Fitting" : "Enter Lens Fitting"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/90 flex items-center justify-end gap-3 shrink-0">
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={isPending}
            className="text-xs font-extrabold uppercase text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 tracking-wider cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSaveDeliveryDetails}
            disabled={isPending}
            className="bg-[#0a52c3] hover:bg-[#0845a8] text-white font-black text-xs h-10 px-5 rounded-xl flex items-center gap-1.5 shadow-md hover:shadow-lg transition-all border-none cursor-pointer hover:scale-[1.01] active:scale-[0.99]"
          >
            {isPending ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving...
              </>
            ) : (
              "Save Changes"
            )}
          </Button>
        </div>

      </div>

      {/* PHONE CAPTURE PROMPT OVERLAY */}
      {showPhonePrompt && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-2xl max-w-sm w-full mx-4 space-y-4 animate-in zoom-in-95 duration-200 relative text-left">
            <button
              onClick={() => setShowPhonePrompt(false)}
              className="absolute top-4 right-4 p-1 rounded-lg text-slate-400 hover:text-slate-650 hover:bg-slate-105 transition-colors cursor-pointer border-none"
            >
              <X className="w-4.5 h-4.5" />
            </button>

            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-600 shrink-0">
                <PhoneCall className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider">WhatsApp Number Required</h4>
                <p className="text-[10px] text-slate-400 font-bold uppercase">Enter phone to send notification</p>
              </div>
            </div>

            <form onSubmit={handleConfirmPhoneSubmit} className="space-y-4">
              <div className="space-y-1">
                <label className="text-[9px] font-black text-slate-455 uppercase tracking-wider">Customer phone number</label>
                <input
                  type="tel"
                  required
                  value={inputPhone}
                  onChange={(e) => setInputPhone(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-700 outline-none focus:border-emerald-500 focus:bg-white transition-all"
                />
                <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider mt-1.5 italic">
                  Note: Format with country code, without "+" or dashes (e.g. 91xxxxxxxxxx). Number will be saved to the database.
                </span>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPhonePrompt(false)}
                  className="flex-1 py-2.5 border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-slate-855 font-black rounded-xl text-[10px] uppercase tracking-wider transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md shadow-emerald-500/10 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Confirm & Send
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
