import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  boolean,
  integer,
  decimal,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { shops } from "./shops";

export const vendorCategories = [
  "FRAMES",
  "LENSES",
  "CONTACT_LENSES",
  "ACCESSORIES",
  "LAB_MACHINERY",
  "GENERAL",
] as const;

export type VendorCategory = (typeof vendorCategories)[number];

export const vendors = pgTable(
  "vendors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    category: varchar("category", { length: 50 }).notNull().default("GENERAL"),
    contactPerson: varchar("contact_person", { length: 255 }),
    phone: varchar("phone", { length: 20 }),
    email: varchar("email", { length: 255 }),
    gstin: varchar("gstin", { length: 20 }),
    panNumber: varchar("pan_number", { length: 20 }),
    address: text("address"),
    city: varchar("city", { length: 100 }),
    state: varchar("state", { length: 100 }),
    pincode: varchar("pincode", { length: 10 }),
    creditPeriodDays: integer("credit_period_days"),
    taxPreference: varchar("tax_preference", { length: 20 }).notNull().default("CGST_SGST"),
    openingBalance: decimal("opening_balance", { precision: 12, scale: 2 }).notNull().default("0.00"),
    currentBalance: decimal("current_balance", { precision: 12, scale: 2 }).notNull().default("0.00"),
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
    legacyExternalIds: jsonb("legacy_external_ids").$type<Record<string, string>>().notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    shopIdIdx: index("vendors_shop_id_idx").on(table.shopId),
    orgIdIdx: index("vendors_org_id_idx").on(table.organizationId),
    nameOrgIdx: uniqueIndex("vendors_org_name_idx").on(table.organizationId, table.name),
    gstinOrgIdx: index("vendors_org_gstin_idx").on(table.organizationId, table.gstin),
    categoryOrgIdx: index("vendors_org_category_idx").on(table.organizationId, table.category),
  })
);
