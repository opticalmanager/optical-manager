import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  boolean,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";

export interface DocumentSequenceConfig {
  prefix: string;
  separator: string;
  includeYear: boolean;
  yearFormat: "YYYY" | "YY" | "FY" | "NONE";
  includeShopCode: boolean;
  paddingDigits: number;
  nextNumber: number;
  suffix?: string;
}

export interface DocumentSeriesSettings {
  invoice?: DocumentSequenceConfig;
  customer?: DocumentSequenceConfig;
  order?: DocumentSequenceConfig & { matchInvoice?: boolean };
}

export interface SocialReviewLinksSettings {
  googleReview?: {
    enabled: boolean;
    url: string;
    showOnInvoices?: boolean;
    showOnReceipts?: boolean;
    showOnPrescriptions?: boolean;
  };
  instagram?: {
    enabled: boolean;
    url: string;
    showOnInvoices?: boolean;
    showOnReceipts?: boolean;
    showOnPrescriptions?: boolean;
  };
}

export interface DocumentTemplatesSettings {
  showPrescriptionOnInvoice?: boolean;
  showPrescriptionOnBooking?: boolean;
  printRxShowEyewearDetails?: boolean;
  printRxShowMedicalHistory?: boolean;
  printRxShowDoctorSignature?: boolean;
  printRxShowGstin?: boolean;
  prescriptionAdvisoryNote?: string;
}

export const shops = pgTable("shops", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  address: text("address"),
  phone: varchar("phone", { length: 20 }),
  email: varchar("email", { length: 255 }),
  isActive: boolean("is_active").notNull().default(true),
  
  // Compliance identifiers
  gstin: varchar("gstin", { length: 50 }),
  cin: varchar("cin", { length: 50 }),
  msmeUdyam: varchar("msme_udyam", { length: 100 }),
  
  // Banking details
  bankName: varchar("bank_name", { length: 255 }),
  bankBranch: varchar("bank_branch", { length: 255 }),
  bankAccountNumber: varchar("bank_account_number", { length: 50 }),
  bankIfsc: varchar("bank_ifsc", { length: 20 }),
  
  // Flexible JSONB settings column for layouts, templates, business rules, loyalty, etc.
  settings: jsonb("settings").$type<{
    nickname?: string;
    businessHours?: Record<string, { open: string; close: string; closed: boolean }>;
    taxationLogic?: "inclusive" | "exclusive";
    defaultTaxRate?: number;
    gstRates?: number[];
    loyaltyEnabled?: boolean;
    loyaltyPointsRatio?: number;
    loyaltyRedeemValue?: number;
    whatsappTemplates?: Record<string, boolean>;
    emailTemplates?: Record<string, boolean>;
    smsAlerts?: Record<string, boolean>;
    expenseCategories?: string[];
    expenseVendors?: Array<{ name: string; contact?: string; phone?: string; email?: string; gstin?: string }>;
    pdfInvoiceTemplate?: "classic" | "elegant" | "compact";
    autoReportSchedule?: { type: "daily" | "weekly" | "off"; email?: string };
    enableBankDetails?: boolean;
    enableTerms?: boolean;
    invoiceTermsNotes?: string;
    prescriptionTermsNotes?: string;
    documentTemplates?: DocumentTemplatesSettings;
    customerGroups?: string[];
    secondaryContacts?: Array<{ name: string; role: string; phone: string; email?: string }>;
    documentSeries?: DocumentSeriesSettings;
    socialReviewLinks?: SocialReviewLinksSettings;
    customization?: any;
    barcodeSeries?: any;
  }>().default({}),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => ({
  orgIdIdx: index("shops_org_id_idx").on(table.organizationId),
}));
