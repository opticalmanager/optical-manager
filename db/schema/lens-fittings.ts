import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  decimal,
  boolean,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { shops } from "./shops";
import { customers } from "./customers";
import { invoices } from "./invoices";
import { orders } from "./orders";
import { vendors } from "./vendors";
import { profiles } from "./profiles";
import { invoiceItems } from "./invoice-items";

export const lensFittings = pgTable(
  "lens_fittings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    vendorId: uuid("vendor_id").references(() => vendors.id, {
      onDelete: "set null",
    }),

    jobCardNumber: varchar("job_card_number", { length: 60 }).notNull(),
    jobDate: varchar("job_date", { length: 20 }).notNull(),
    dueDate: varchar("due_date", { length: 20 }),
    orderTime: varchar("order_time", { length: 20 }),
    challanNumber: varchar("challan_number", { length: 100 }),
    challanDate: varchar("challan_date", { length: 20 }),
    dealerName: varchar("dealer_name", { length: 255 }),
    itemType: varchar("item_type", { length: 30 }).notNull().default("SP"),

    // 5 Lab Fitting Workflow Stages
    isOrdered: boolean("is_ordered").notNull().default(false),
    orderedDate: varchar("ordered_date", { length: 20 }),
    isReceived: boolean("is_received").notNull().default(false),
    receivedDate: varchar("received_date", { length: 20 }),
    isQcDone: boolean("is_qc_done").notNull().default(false),
    qcDate: varchar("qc_date", { length: 20 }),
    isReady: boolean("is_ready").notNull().default(false),
    readyDate: varchar("ready_date", { length: 20 }),
    readyTime: varchar("ready_time", { length: 20 }),
    isDelivered: boolean("is_delivered").notNull().default(false),
    deliveredDate: varchar("delivered_date", { length: 20 }),

    // Exception Flags
    isCancelled: boolean("is_cancelled").notNull().default(false),
    isReturned: boolean("is_returned").notNull().default(false),
    isDamaged: boolean("is_damaged").notNull().default(false),

    remarks: text("remarks"),
    totalQuantity: integer("total_quantity").notNull().default(0),
    totalAmount: decimal("total_amount", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),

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
    invoiceUniqueIdx: uniqueIndex("lens_fittings_invoice_id_unique").on(
      table.invoiceId
    ),
    shopIdIdx: index("lens_fittings_shop_id_idx").on(table.shopId),
    orgIdIdx: index("lens_fittings_org_id_idx").on(table.organizationId),
    jobCardIdx: index("lens_fittings_job_card_idx").on(
      table.shopId,
      table.jobCardNumber
    ),
  })
);

export const lensFittingItems = pgTable(
  "lens_fitting_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fittingId: uuid("fitting_id")
      .notNull()
      .references(() => lensFittings.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    invoiceItemId: uuid("invoice_item_id").references(() => invoiceItems.id, {
      onDelete: "set null",
    }),
    brand: varchar("brand", { length: 120 }),
    description: varchar("description", { length: 255 }).notNull(),
    rate: decimal("rate", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),
    quantity: integer("quantity").notNull().default(1),
    total: decimal("total", { precision: 10, scale: 2 })
      .notNull()
      .default("0.00"),
    isReturned: boolean("is_returned").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    fittingIdIdx: index("lens_fitting_items_fitting_id_idx").on(
      table.fittingId
    ),
    orgIdIdx: index("lens_fitting_items_org_id_idx").on(table.organizationId),
  })
);
