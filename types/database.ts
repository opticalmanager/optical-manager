/**
 * Database-related TypeScript types inferred from Drizzle schema.
 *
 * These types are derived from the Drizzle table definitions,
 * providing type safety for insert and select operations.
 */

import type { InferInsertModel, InferSelectModel } from "drizzle-orm";
import { vendorCategories } from "@/db/schema";
import type {
  organizations,
  profiles,
  shops,
  subscriptions,
  customers,
  prescriptions,
  inventory,
  frameDetails,
  invoices,
  invoiceItems,
  stockMovements,
  receipts,
  orders,
  salesReturns,
  salesReturnItems,
  customerCreditLedger,
  vendors,
  VendorCategory,
  purchaseOrders,
  purchaseOrderItems,
  vendorPayments,
  purchaseReturns,
  purchaseReturnItems,
  stockTransfers,
  stockTransferItems,
  SocialReviewLinksSettings,
  DocumentTemplatesSettings,
} from "@/db/schema";

export type { SocialReviewLinksSettings, DocumentTemplatesSettings };

// --- Select Types (reading from DB) ---
export type Organization = InferSelectModel<typeof organizations>;
export type Profile = InferSelectModel<typeof profiles>;
export type Shop = InferSelectModel<typeof shops>;
export type Subscription = InferSelectModel<typeof subscriptions>;
export type Customer = InferSelectModel<typeof customers>;
export type Prescription = InferSelectModel<typeof prescriptions>;
export type InventoryItem = InferSelectModel<typeof inventory>;
export type FrameDetail = InferSelectModel<typeof frameDetails>;
export type Invoice = InferSelectModel<typeof invoices>;
export type InvoiceItem = InferSelectModel<typeof invoiceItems>;
export type StockMovement = InferSelectModel<typeof stockMovements>;
export type Receipt = InferSelectModel<typeof receipts>;
export type Order = InferSelectModel<typeof orders>;
export type SalesReturn = InferSelectModel<typeof salesReturns>;
export type SalesReturnItem = InferSelectModel<typeof salesReturnItems>;
export type CustomerCreditLedger = InferSelectModel<typeof customerCreditLedger>;
export type Vendor = InferSelectModel<typeof vendors>;
export type PurchaseOrder = InferSelectModel<typeof purchaseOrders>;
export type PurchaseOrderItem = InferSelectModel<typeof purchaseOrderItems>;
export type VendorPayment = InferSelectModel<typeof vendorPayments>;
export type PurchaseReturn = InferSelectModel<typeof purchaseReturns>;
export type PurchaseReturnItem = InferSelectModel<typeof purchaseReturnItems>;
export type StockTransfer = InferSelectModel<typeof stockTransfers>;
export type StockTransferItem = InferSelectModel<typeof stockTransferItems>;

// --- Insert Types (writing to DB) ---
export type NewOrganization = InferInsertModel<typeof organizations>;
export type NewProfile = InferInsertModel<typeof profiles>;
export type NewShop = InferInsertModel<typeof shops>;
export type NewSubscription = InferInsertModel<typeof subscriptions>;
export type NewCustomer = InferInsertModel<typeof customers>;
export type NewPrescription = InferInsertModel<typeof prescriptions>;
export type NewInventoryItem = InferInsertModel<typeof inventory>;
export type NewFrameDetail = InferInsertModel<typeof frameDetails>;
export type NewInvoice = InferInsertModel<typeof invoices>;
export type NewInvoiceItem = InferInsertModel<typeof invoiceItems>;
export type NewStockMovement = InferInsertModel<typeof stockMovements>;
export type NewReceipt = InferInsertModel<typeof receipts>;
export type NewOrder = InferInsertModel<typeof orders>;
export type NewSalesReturn = InferInsertModel<typeof salesReturns>;
export type NewSalesReturnItem = InferInsertModel<typeof salesReturnItems>;
export type NewCustomerCreditLedger = InferInsertModel<typeof customerCreditLedger>;
export type NewVendor = InferInsertModel<typeof vendors>;
export type NewPurchaseOrder = InferInsertModel<typeof purchaseOrders>;
export type NewPurchaseOrderItem = InferInsertModel<typeof purchaseOrderItems>;
export type NewVendorPayment = InferInsertModel<typeof vendorPayments>;
export type NewPurchaseReturn = InferInsertModel<typeof purchaseReturns>;
export type NewPurchaseReturnItem = InferInsertModel<typeof purchaseReturnItems>;
export type NewStockTransfer = InferInsertModel<typeof stockTransfers>;
export type NewStockTransferItem = InferInsertModel<typeof stockTransferItems>;

export { vendorCategories };
export type { VendorCategory };
