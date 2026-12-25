import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  decimal,
  integer,
  boolean,
  date,
  jsonb,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { shops } from "./shops";
import { profiles } from "./profiles";
import { inventory } from "./inventory";
import { purchaseOrders } from "./purchase-orders";

export const stockTransferStatusEnum = pgEnum("stock_transfer_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
]);

export interface StockTransferSpecSnapshot {
  frameDetails?: {
    modelNumber?: string | null;
    colorCode?: string | null;
    size?: string | null;
    material?: string | null;
    frameShape?: string | null;
    targetDemographic?: string | null;
  } | null;
  sunglassDetails?: {
    modelNumber?: string | null;
    frameShape?: string | null;
    frameColor?: string | null;
    lensColor?: string | null;
    size?: string | null;
    gender?: string | null;
    isPolarized?: boolean | null;
    uvProtection?: string | null;
  } | null;
  lensDetails?: {
    design?: string | null;
    refractiveIndex?: string | null;
    material?: string | null;
    blankDiameter?: number | null;
    stockPower?: string | null;
    sphere?: string | null;
    cylinder?: string | null;
    axis?: string | null;
    addPower?: string | null;
    isUncoated?: boolean;
    isAntiReflective?: boolean;
    isBlueControl?: boolean;
    isTinted?: boolean;
    isPolarized?: boolean;
    isHardCoat?: boolean;
    isPhotochromic?: boolean;
  } | null;
  contactLensDetails?: {
    modality?: string | null;
    boxQuantity?: number | null;
    baseCurve?: string | null;
    diameter?: string | null;
    color?: string | null;
    sphere?: string | null;
    cylinder?: string | null;
    axis?: string | null;
    addPower?: string | null;
  } | null;
  accessoryDetails?: {
    type?: string | null;
    sizeVolume?: string | null;
    colorPattern?: string | null;
  } | null;
}

export const stockTransfers = pgTable(
  "stock_transfers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    fromShopId: uuid("from_shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    toShopId: uuid("to_shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    transferNumber: varchar("transfer_number", { length: 100 }).notNull(),
    transferDate: date("transfer_date").notNull(),
    sourcePurchaseOrderId: uuid("source_purchase_order_id").references(
      () => purchaseOrders.id,
      { onDelete: "set null" }
    ),
    sourcePurchaseNumber: varchar("source_purchase_number", { length: 100 }),
    status: stockTransferStatusEnum("status").notNull().default("PENDING"),
    totalItems: integer("total_items").notNull().default(0),
    totalQuantity: integer("total_quantity").notNull().default(0),
    totalValue: decimal("total_value", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    dispatchNotes: text("dispatch_notes"),
    rejectionReason: text("rejection_reason"),
    dispatchedBy: uuid("dispatched_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    dispatchedByName: varchar("dispatched_by_name", { length: 255 }),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    approvedBy: uuid("approved_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    approvedByName: varchar("approved_by_name", { length: 255 }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgTransferNoIdx: uniqueIndex("stock_transfers_org_number_idx").on(
      table.organizationId,
      table.transferNumber
    ),
    toShopStatusIdx: index("stock_transfers_to_shop_status_idx").on(
      table.organizationId,
      table.toShopId,
      table.status
    ),
    fromShopCreatedIdx: index("stock_transfers_from_shop_created_idx").on(
      table.organizationId,
      table.fromShopId,
      table.createdAt
    ),
  })
);

export const stockTransferItems = pgTable(
  "stock_transfer_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => stockTransfers.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sourceInventoryId: uuid("source_inventory_id").references(
      () => inventory.id,
      { onDelete: "set null" }
    ),
    destinationInventoryId: uuid("destination_inventory_id").references(
      () => inventory.id,
      { onDelete: "set null" }
    ),
    productName: varchar("product_name", { length: 255 }).notNull(),
    productCode: varchar("product_code", { length: 100 }),
    sku: varchar("sku", { length: 100 }),
    category: varchar("category", { length: 50 }).notNull(),
    brand: varchar("brand", { length: 255 }),
    model: varchar("model", { length: 255 }),
    hsnCode: varchar("hsn_code", { length: 20 }),
    quantity: integer("quantity").notNull().default(1),
    costPrice: decimal("cost_price", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),
    sellingPrice: decimal("selling_price", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),
    lineTotal: decimal("line_total", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    cgstPercent: decimal("cgst_percent", { precision: 5, scale: 2 })
      .notNull()
      .default("0.00"),
    sgstPercent: decimal("sgst_percent", { precision: 5, scale: 2 })
      .notNull()
      .default("0.00"),
    igstPercent: decimal("igst_percent", { precision: 5, scale: 2 })
      .notNull()
      .default("0.00"),
    batchNumber: varchar("batch_number", { length: 100 }),
    expiryDate: date("expiry_date"),
    requiresExpiryTracking: boolean("requires_expiry_tracking")
      .notNull()
      .default(false),
    specSnapshot: jsonb("spec_snapshot").$type<StockTransferSpecSnapshot>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    transferIdIdx: index("stock_transfer_items_transfer_idx").on(
      table.transferId
    ),
    sourceInvIdx: index("stock_transfer_items_source_inv_idx").on(
      table.sourceInventoryId
    ),
  })
);
