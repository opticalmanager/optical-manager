import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  boolean,
  decimal,
  integer,
  pgEnum,
  date,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { shops } from "./shops";
import { organizations } from "./organizations";
import { vendors } from "./vendors";

export const inventoryCategoryEnum = pgEnum("inventory_category", [
  "FRAME",
  "LENS",
  "CONTACT_LENS",
  "ACCESSORY",
  "SOLUTION",
  "SUNGLASSES",
]);

export const inventory = pgTable("inventory", {
  id: uuid("id").primaryKey().defaultRandom(),
  shopId: uuid("shop_id")
    .notNull()
    .references(() => shops.id, { onDelete: "cascade" }),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  productName: varchar("product_name", { length: 255 }),
  productCode: varchar("product_code", { length: 100 }),
  category: varchar("category", { length: 50 }).notNull(),
  brand: varchar("brand", { length: 255 }),
  model: varchar("model", { length: 255 }),
  sku: varchar("sku", { length: 100 }),
  price: decimal("price", { precision: 10, scale: 2 }),
  costPrice: decimal("cost_price", { precision: 10, scale: 2 }),
  quantity: integer("quantity").notNull().default(0),
  minQuantity: integer("min_quantity").notNull().default(5),
  isActive: boolean("is_active").notNull().default(true),
  allowNegativeStock: boolean("allow_negative_stock"), // null = inherit from category/global, true = allow, false = disallow
  
  // Shared expanded columns
  imageUrl: text("image_url"),
  hsnCode: varchar("hsn_code", { length: 20 }),
  cgstPercent: decimal("cgst_percent", { precision: 5, scale: 2 }).notNull().default("0.00"),
  sgstPercent: decimal("sgst_percent", { precision: 5, scale: 2 }).notNull().default("0.00"),
  igstPercent: decimal("igst_percent", { precision: 5, scale: 2 }).notNull().default("0.00"),
  vendorId: uuid("vendor_id").references(() => vendors.id, { onDelete: "set null" }),
  vendorName: varchar("vendor_name", { length: 255 }),
  rackLocation: varchar("rack_location", { length: 100 }),
  requiresExpiryTracking: boolean("requires_expiry_tracking").notNull().default(false),
  batchNumber: varchar("batch_number", { length: 100 }),
  expiryDate: date("expiry_date"),
  
  // Purchase details additions
  purchaseInvoiceNo: varchar("purchase_invoice_no", { length: 100 }),
  inwardDate: date("inward_date"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  shopIdIdx: index("inventory_shop_id_idx").on(table.shopId),
  orgIdIdx: index("inventory_org_id_idx").on(table.organizationId),
  categoryIdx: index("inventory_category_idx").on(table.category),
  skuIdx: index("inventory_sku_idx").on(table.sku),
  nameIdx: index("inventory_name_idx").on(table.name),
  productCodeShopIdx: uniqueIndex("inventory_shop_product_code_idx").on(table.shopId, table.productCode),
  productCodeIdx: index("inventory_product_code_idx").on(table.productCode),
  shopActiveIdx: index("inventory_shop_active_idx").on(table.shopId, table.isActive),
  orgActiveIdx: index("inventory_org_active_idx").on(table.organizationId, table.isActive),
  vendorIdIdx: index("inventory_vendor_id_idx").on(table.vendorId),
}));
