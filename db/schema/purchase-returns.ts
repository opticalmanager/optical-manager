import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  decimal,
  integer,
  date,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { shops } from "./shops";
import { organizations } from "./organizations";
import { vendors } from "./vendors";
import { inventory } from "./inventory";
import { profiles } from "./profiles";

export const purchaseReturns = pgTable(
  "purchase_returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    vendorId: uuid("vendor_id").references(() => vendors.id, {
      onDelete: "set null",
    }),
    vendorName: varchar("vendor_name", { length: 255 }),
    vendorGstin: varchar("vendor_gstin", { length: 20 }),
    returnNumber: varchar("return_number", { length: 100 }).notNull(),
    returnDate: date("return_date").notNull(),
    financialYear: varchar("financial_year", { length: 20 }),
    grossAmount: decimal("gross_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    discountAmount: decimal("discount_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    gstAmount: decimal("gst_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    netAmount: decimal("net_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    status: varchar("status", { length: 20 }).notNull().default("COMPLETED"),
    notes: text("notes"),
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
    shopDateIdx: index("purchase_returns_shop_date_idx").on(
      table.shopId,
      table.returnDate
    ),
    orgVendorIdx: index("purchase_returns_org_vendor_idx").on(
      table.organizationId,
      table.vendorId
    ),
    legacyKeyShopIdx: uniqueIndex("purchase_returns_shop_legacy_key_idx").on(
      table.shopId,
      table.legacyExternalKey
    ),
  })
);

export const purchaseReturnItems = pgTable(
  "purchase_return_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purchaseReturnId: uuid("purchase_return_id")
      .notNull()
      .references(() => purchaseReturns.id, { onDelete: "cascade" }),
    inventoryId: uuid("inventory_id").references(() => inventory.id, {
      onDelete: "set null",
    }),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    serialNumber: integer("serial_number").notNull().default(1),
    category: varchar("category", { length: 50 }),
    hsnCode: varchar("hsn_code", { length: 20 }),
    productCode: varchar("product_code", { length: 100 }),
    brand: varchar("brand", { length: 255 }),
    productName: varchar("product_name", { length: 255 }).notNull(),
    retailPrice: decimal("retail_price", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),
    quantity: integer("quantity").notNull().default(1),
    discountAmount: decimal("discount_amount", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),
    gstPercent: decimal("gst_percent", { precision: 5, scale: 2 })
      .notNull()
      .default("0.00"),
    gstAmount: decimal("gst_amount", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),
    netTotal: decimal("net_total", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    returnIdIdx: index("purchase_return_items_return_id_idx").on(
      table.purchaseReturnId
    ),
    inventoryIdIdx: index("purchase_return_items_inventory_id_idx").on(
      table.inventoryId
    ),
    shopIdIdx: index("purchase_return_items_shop_id_idx").on(table.shopId),
  })
);
