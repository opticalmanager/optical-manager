import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  decimal,
  date,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { shops } from "./shops";
import { organizations } from "./organizations";
import { vendors } from "./vendors";
import { purchaseOrders } from "./purchase-orders";
import { profiles } from "./profiles";

export const vendorPayments = pgTable(
  "vendor_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "cascade" }),
    purchaseOrderId: uuid("purchase_order_id").references(() => purchaseOrders.id, {
      onDelete: "set null",
    }),
    voucherNumber: varchar("voucher_number", { length: 100 }),
    paymentDate: date("payment_date").notNull(),
    paymentMode: varchar("payment_mode", { length: 50 }).notNull().default("CASH"),
    transactionType: varchar("transaction_type", { length: 40 })
      .notNull()
      .default("PAYMENT"),
    openingBalance: decimal("opening_balance", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    debitAmount: decimal("debit_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    creditAmount: decimal("credit_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    closingBalance: decimal("closing_balance", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    remarks: text("remarks"),
    legacyExternalKey: varchar("legacy_external_key", { length: 140 }),
    createdBy: uuid("created_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    shopVendorDateIdx: index("vendor_payments_shop_vendor_date_idx").on(
      table.shopId,
      table.vendorId,
      table.paymentDate
    ),
    orgVendorIdx: index("vendor_payments_org_vendor_idx").on(
      table.organizationId,
      table.vendorId
    ),
    poIdIdx: index("vendor_payments_po_id_idx").on(table.purchaseOrderId),
    legacyKeyShopIdx: uniqueIndex("vendor_payments_shop_legacy_key_idx").on(
      table.shopId,
      table.legacyExternalKey
    ),
  })
);
