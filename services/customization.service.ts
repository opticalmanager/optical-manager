import { db } from "@/lib/drizzle";
import { organizations, shops } from "@/db/schema";
import { eq } from "drizzle-orm";
import { parseShopSettings } from "@/utils/shop-settings";
import { resolveAutoAddCustomItemsToInventory } from "@/lib/order-inventory-policy";

export interface ModuleCustomizationItem {
  id: string;
  name: string;
  description: string;
  category: "fields" | "display" | "workflow" | "printing";
  enabled: boolean;
  required?: boolean;
  defaultValue?: string | number | boolean;
  type: "toggle" | "select" | "text" | "number" | "multiselect";
  options?: string[];
  scope: "all" | "shop_only" | "org_only";
  enabledShopIds?: string[];
}

export interface ModuleConfig {
  id: string;
  title: string;
  subtitle: string;
  items: ModuleCustomizationItem[];
}

export interface CustomizationConfig {
  dashboard: ModuleConfig;
  inventory: ModuleConfig;
  sales: ModuleConfig;
  invoices: ModuleConfig;
  vendors: ModuleConfig;
  customers: ModuleConfig;
  appointments: ModuleConfig;
  reports: ModuleConfig;
}

export const DEFAULT_CUSTOMIZATION_CONFIG: CustomizationConfig = {
  dashboard: {
    id: "dashboard",
    title: "Dashboard Customization",
    subtitle: "Configure overview metrics, KPI cards, visual charts, and default analytics timeframes.",
    items: [
      {
        id: "kpi_revenue_growth",
        name: "Revenue Growth Card",
        description: "Display total revenue and period-over-period percentage growth.",
        category: "display",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "kpi_orders_count",
        name: "Total Orders Metric",
        description: "Show total order volume count in the KPI summary bar.",
        category: "display",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "kpi_pending_dues",
        name: "Outstanding Dues Counter",
        description: "Display accumulated unpaid customer dues on the main screen.",
        category: "display",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "kpi_stock_alerts",
        name: "Critical Low Stock Alerts",
        description: "Show high-priority red alert pill when SKUs cross minimum reorder level.",
        category: "display",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "default_timeframe",
        name: "Default Dashboard Timeframe",
        description: "Initial time window loaded when opening the store dashboard.",
        category: "workflow",
        enabled: true,
        defaultValue: "MONTH",
        type: "select",
        options: ["TODAY", "WEEK", "MONTH", "YEAR"],
        scope: "all",
      },
      {
        id: "quick_action_new_invoice",
        name: "Quick Action: + New Invoice",
        description: "Show prominent 1-click POS invoice creation button in header bar.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "quick_action_add_patient",
        name: "Quick Action: + Add Patient",
        description: "Display top-level quick patient onboarding shortcut.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
    ],
  },
  inventory: {
    id: "inventory",
    title: "Inventory & Catalog Customization",
    subtitle: "Tailor product catalog fields, barcode scanning preferences, low-stock thresholds, and brand categorizations.",
    items: [
      {
        id: "field_barcode_scanner",
        name: "Barcode / QR Scanner Field",
        description: "Enable dedicated camera / hardware barcode lookup field in product forms.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "field_hsn_code",
        name: "HSN / SAC Code Column",
        description: "Show HSN code in inventory tables and product detail modals.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "field_frame_dimensions",
        name: "Frame Eye / Bridge / Temple Size",
        description: "Display structural millimeter dimensions (e.g. 52-18-140) on frames.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "field_lens_index",
        name: "Lens Refractive Index",
        description: "Track refractive index ratings (1.56, 1.61, 1.67, 1.74) for ophthalmic lenses.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "low_stock_global_threshold",
        name: "Default Low-Stock Threshold",
        description: "Default minimum quantity before triggering low-inventory alerts across shops.",
        category: "workflow",
        enabled: true,
        defaultValue: 5,
        type: "number",
        scope: "all",
      },
      {
        id: "auto_generate_sku",
        name: "Auto-Generate Sequential SKU",
        description: "Automatically formulate SKU codes from category, brand, and sequence numbers.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "allow_negative_stock",
        name: "Allow Negative Stock Invoicing",
        description: "Permit billing items when physical on-hand stock is temporarily zero.",
        category: "workflow",
        enabled: false,
        type: "toggle",
        scope: "all",
      },
      {
        id: "show_only_active_sku_counts",
        name: "Show Only Active SKU Counts",
        description: "Display only active units (qty > 0) in inventory lists and SKU counts across all stores, hiding sold-out and zero-quantity items unless searched.",
        category: "display",
        enabled: false,
        type: "toggle",
        scope: "org_only",
      },
      {
        id: "allow_cross_store_inventory_view",
        name: "Cross-Store Inventory Switcher",
        description:
          "Show a store dropdown on every store's Inventory page to view and update inventory across other branches in your organization (live cloud view only — never synced to local device storage).",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "org_only",
      },
      {
        id: "unique_barcode_per_stock_unit",
        name: "Unique Barcode / Product Code Per Stock Unit",
        description:
          "Assign a distinct sequential barcode / product code to every single unit added during stock-in (Purchase Add, AI Scan, CSV Import, Inventory Add & Quick Stock Add), splitting multi-quantity inward entries into individual 1-qty units while keeping compact range-based row entry in the UI.",
        category: "workflow",
        enabled: false,
        type: "toggle",
        scope: "org_only",
      },
    ],
  },
  sales: {
    id: "sales",
    title: "Sales & Orders Customization",
    subtitle: "Customize checkout workflow steps, fulfillment statuses, sales counter fields, and order routing.",
    items: [
      {
        id: "field_salesperson_tag",
        name: "Assigned Salesperson / Staff Tag",
        description: "Prompt for staff member / salesperson attribution during checkout.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "field_order_notes",
        name: "Internal Workshop Notes",
        description: "Allow lab technicians and fitting staff to attach private workshop notes.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "allow_custom_product_order",
        name: "Allow Custom / Non-Inventory Product Orders",
        description:
          "Permit booking customer orders on the New Invoice page even when a product is not in store inventory. When turned OFF, only in-stock inventory products can be billed (Lenses category is always exempt and permits custom lens entries).",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "auto_add_custom_items_to_inventory",
        name: "Auto-Add Custom Items to Inventory",
        description:
          "Automatically create negative-stock inventory records (CUST-...) when billing custom/non-inventory items or lenses on the New Invoice page. Only available when 'Allow Custom / Non-Inventory Product Orders' is ON. Defaults to OFF so billing does not pollute inventory.",
        category: "workflow",
        enabled: false,
        type: "toggle",
        scope: "all",
      },
      {
        id: "workflow_enable_fitting_stage",
        name: "Optical Lab Fitting Stage",
        description: "Include 'IN FITTING / LAB' step in order lifecycle before final delivery.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "workflow_require_advance_payment",
        name: "Require Minimum Advance Deposit",
        description: "Enforce a minimum percentage deposit before booking custom prescription orders.",
        category: "workflow",
        enabled: false,
        defaultValue: 30,
        type: "number",
        scope: "all",
      },
      {
        id: "display_order_delivery_countdown",
        name: "Expected Delivery Date Badge",
        description: "Highlight estimated delivery dates and overdue alerts on active orders.",
        category: "display",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
    ],
  },
  invoices: {
    id: "invoices",
    title: "Invoices & Billing Customization",
    subtitle: "Configure invoice layout, GST breakdown columns, thermal vs A4 templates, and legal terms.",
    items: [
      {
        id: "print_show_bank_qr",
        name: "Dynamic UPI Payment QR Code",
        description: "Embed instant payment UPI QR code on printed A4 and thermal invoices.",
        category: "printing",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "print_show_doctor_signature",
        name: "Optometrist / Doctor Signature Box",
        description: "Include dedicated clinical refractionist sign-off block on invoices.",
        category: "printing",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "print_show_gst_breakdown",
        name: "Itemized CGST / SGST / IGST Table",
        description: "Show explicit column-by-column tax breakdown on customer invoice copies.",
        category: "printing",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "print_terms_and_conditions",
        name: "Warranty & Return Terms Footer",
        description: "Display store policy, guarantee period, and return rules at invoice footer.",
        category: "printing",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "print_show_prescription_invoice",
        name: "Show Customer Prescription on Invoice",
        description: "Display customer optical refraction details (Distance & Near Rx) in a dedicated clinical table on tax invoices if present.",
        category: "printing",
        enabled: false,
        type: "toggle",
        scope: "all",
      },
      {
        id: "print_show_prescription_booking",
        name: "Show Customer Prescription on Booking Form",
        description: "Display customer optical refraction details (Distance & Near Rx) in a dedicated clinical table on optical booking forms / receipts.",
        category: "printing",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "print_rx_show_eyewear_details",
        name: "Show Frame & Lens Info on Prescription",
        description: "Display selected frame and optical lens names (without pricing) on the dedicated Prescription printout.",
        category: "printing",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "print_rx_show_medical_history",
        name: "Show Clinical History on Prescription",
        description: "Include patient chief complaint, systemic illnesses, and allergies (if recorded) on the Prescription printout.",
        category: "printing",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "print_rx_show_doctor_signature",
        name: "Show Optometrist Signature on Prescription",
        description: "Include dedicated authorized Optometrist / Doctor sign-off block on clinical Rx printouts.",
        category: "printing",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "print_rx_show_gstin",
        name: "Show Store GSTIN / CIN on Prescription",
        description: "Optionally include business GSTIN and CIN registration identifiers in the Prescription clinic header.",
        category: "printing",
        enabled: false,
        type: "toggle",
        scope: "all",
      },
      {
        id: "invoice_allow_custom_date",
        name: "Allow Backdated / Advance Billing",
        description: "Permit authorized staff to adjust invoice date/time when entering historical records.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "invoice_require_customer_phone",
        name: "Require Customer Mobile Number on Invoices",
        description:
          "Always require a valid 10-digit customer mobile number when creating bills or invoices. Turn OFF to permit quick counter billing without a phone number.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "enable_bill_to_bill",
        name: "Enable Bill-to-Bill (Inter-Branch Cost Billing)",
        description:
          "Allow selected branches to issue B2B GST invoices at cost price to sibling branches or sister entities with different GSTINs.",
        category: "workflow",
        enabled: false,
        type: "toggle",
        scope: "org_only",
        enabledShopIds: [],
      },
    ],
  },
  vendors: {
    id: "vendors",
    title: "Vendors & Purchases Customization",
    subtitle: "Manage supplier profile fields, purchase order numbering formats, and vendor expense tracking.",
    items: [
      {
        id: "vendor_field_gstin",
        name: "Vendor GSTIN Validation",
        description: "Require and validate 15-digit GSTIN on supplier purchase invoices.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "vendor_po_prefix",
        name: "Purchase Order Prefix",
        description: "Default prefix code for outgoing purchase orders (e.g. 'PO-2026-').",
        category: "workflow",
        enabled: true,
        defaultValue: "PO-",
        type: "text",
        scope: "all",
      },
      {
        id: "vendor_auto_stock_inward",
        name: "Instant Stock Inwarding",
        description: "Automatically increase inventory counts the moment a purchase invoice is marked received.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "vendor_track_payment_due_dates",
        name: "Vendor Payment Due Reminders",
        description: "Track credit terms (e.g. Net 30/60) and display upcoming supplier balance dues.",
        category: "display",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
    ],
  },
  customers: {
    id: "customers",
    title: "Customers & Clinical Customization",
    subtitle: "Configure patient onboarding fields, eye refraction matrix parameters, and clinical history tracking.",
    items: [
      {
        id: "field_pupillary_distance",
        name: "Pupillary Distance (PD / Monocular PD)",
        description: "Include individual Right / Left PD fields in refraction prescription cards.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "field_cylinder_axis_precision",
        name: "Axis & Cylinder Fractional Steps",
        description: "Support 0.25D cylinder steps and precise 1-degree axis alignment.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "field_medical_history_tags",
        name: "Systemic Illness & Allergy Flags",
        description: "Show quick medical history tags (Diabetes, Hypertension, Dry Eyes) in patient card.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "require_mobile_number",
        name: "Enforce 10-Digit Mobile Number",
        description: "Require a valid 10-digit mobile number before registering a patient profile.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "clinical_auto_fill_doctor",
        name: "Auto-Fill Default Examining Doctor",
        description: "Pre-populate the logged-in optometrist / clinician name on new eye tests.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
    ],
  },
  appointments: {
    id: "appointments",
    title: "Appointments & Reminders Customization",
    subtitle: "Set up appointment slots, eye exam booking categories, automated reminders, and calendar preferences.",
    items: [
      {
        id: "default_slot_duration",
        name: "Default Consultation Slot Duration",
        description: "Duration allocated per eye checkup booking.",
        category: "workflow",
        enabled: true,
        defaultValue: 30,
        type: "select",
        options: ["15 min", "30 min", "45 min", "60 min"],
        scope: "all",
      },
      {
        id: "auto_send_booking_sms",
        name: "Automated SMS / WhatsApp Confirmation",
        description: "Send instant confirmation message with appointment time upon booking.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "display_upcoming_calendar_widget",
        name: "Daily Appointment Strip on Counter",
        description: "Show a compact top banner with today's scheduled eye tests on the sales desk.",
        category: "display",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
    ],
  },
  reports: {
    id: "reports",
    title: "Reports & Analytics Customization",
    subtitle: "Customize sales summary aggregations, GST filing exports, stock valuation columns, and automated digests.",
    items: [
      {
        id: "report_include_tax_breakdown",
        name: "Detailed GST Filing Columns",
        description: "Export GSTR-1 matching columns (Taxable Value, CGST, SGST, IGST) in CSV/Excel.",
        category: "fields",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "report_daily_closing_summary",
        name: "Daily Cash & UPI Drawer Reconciler",
        description: "Generate end-of-day register closing report comparing cash drawer with system totals.",
        category: "workflow",
        enabled: true,
        type: "toggle",
        scope: "all",
      },
      {
        id: "report_export_formats",
        name: "Enabled Export Formats",
        description: "File types permitted for downloading accounting and inventory audit logs.",
        category: "printing",
        enabled: true,
        defaultValue: "CSV & PDF",
        type: "select",
        options: ["CSV Only", "PDF Only", "CSV & PDF", "Excel (.xlsx)"],
        scope: "all",
      },
    ],
  },
};

/**
 * Retrieve customization settings with organization defaults and optional shop-level overrides.
 */
export async function getCustomizationSettings(
  organizationId: string,
  shopId?: string | null
): Promise<CustomizationConfig> {
  const [org] = await db
    .select({
      id: organizations.id,
      settings: organizations.settings,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  const orgCustomization = ((org?.settings as any)?.customization as Partial<CustomizationConfig>) || {};

  let shopCustomization: Partial<CustomizationConfig> = {};
  if (shopId) {
    const [shop] = await db
      .select({
        id: shops.id,
        settings: shops.settings,
      })
      .from(shops)
      .where(eq(shops.id, shopId))
      .limit(1);

    const parsedShopSettings = parseShopSettings(shop?.settings);
    shopCustomization = (parsedShopSettings?.customization as Partial<CustomizationConfig>) || {};
  }

  // Deep merge default config with org config and shop overrides
  const merged: CustomizationConfig = JSON.parse(JSON.stringify(DEFAULT_CUSTOMIZATION_CONFIG));

  (Object.keys(merged) as Array<keyof CustomizationConfig>).forEach((moduleKey) => {
    const defaultModule = merged[moduleKey];
    const orgModule = orgCustomization[moduleKey];
    const shopModule = shopCustomization[moduleKey];

    if (orgModule && Array.isArray(orgModule.items)) {
      orgModule.items.forEach((orgItem) => {
        const target = defaultModule.items.find((i) => i.id === orgItem.id);
        if (target) {
          if (typeof orgItem.enabled === "boolean") target.enabled = orgItem.enabled;
          if (orgItem.defaultValue !== undefined) target.defaultValue = orgItem.defaultValue;
          if (Array.isArray(orgItem.enabledShopIds)) {
            target.enabledShopIds = orgItem.enabledShopIds.filter((s): s is string => typeof s === "string");
          }
        }
      });
    }

    if (shopModule && Array.isArray(shopModule.items)) {
      shopModule.items.forEach((shopItem) => {
        const target = defaultModule.items.find((i) => i.id === shopItem.id);
        if (target) {
          if (typeof shopItem.enabled === "boolean") target.enabled = shopItem.enabled;
          if (shopItem.defaultValue !== undefined) target.defaultValue = shopItem.defaultValue;
          if (Array.isArray(shopItem.enabledShopIds)) {
            target.enabledShopIds = shopItem.enabledShopIds.filter((s): s is string => typeof s === "string");
          }
        }
      });
    }
  });

  return merged;
}

/**
 * Update customization settings at Organization or Shop level.
 */
export async function updateCustomizationSettings(
  organizationId: string,
  shopId: string | null | undefined,
  config: Partial<CustomizationConfig>
): Promise<{ success: boolean; message: string }> {
  try {
    // Enforce smart dependency invariant: if custom product ordering is OFF,
    // auto-adding custom items to inventory must also be forced OFF.
    const sanitizedConfig: Partial<CustomizationConfig> = config?.sales?.items
      ? {
          ...config,
          sales: {
            ...config.sales,
            items: (() => {
              const allowCustomItem = config.sales!.items.find(
                (i) => i.id === "allow_custom_product_order"
              );
              const isAllowCustomOff = allowCustomItem ? !allowCustomItem.enabled : false;
              if (!isAllowCustomOff) return config.sales!.items;
              return config.sales!.items.map((i) =>
                i.id === "auto_add_custom_items_to_inventory" ? { ...i, enabled: false } : i
              );
            })(),
          },
        }
      : config;

    if (shopId) {
      // Update Shop-level customization override
      const [shop] = await db
        .select({ id: shops.id, settings: shops.settings })
        .from(shops)
        .where(eq(shops.id, shopId))
        .limit(1);

      if (!shop) {
        return { success: false, message: "Shop not found." };
      }

      const currentSettings = parseShopSettings(shop.settings);
      const updatedSettings = {
        ...currentSettings,
        customization: sanitizedConfig,
      };

      await db
        .update(shops)
        .set({
          settings: updatedSettings as any,
          updatedAt: new Date(),
        })
        .where(eq(shops.id, shopId));

      return { success: true, message: "Shop customization overrides saved successfully!" };
    } else {
      // Update Organization-wide default customization
      const [org] = await db
        .select({ id: organizations.id, settings: organizations.settings })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      if (!org) {
        return { success: false, message: "Organization not found." };
      }

      const currentSettings = (org.settings as Record<string, any>) || {};
      const updatedSettings = {
        ...currentSettings,
        customization: sanitizedConfig,
      };

      await db
        .update(organizations)
        .set({
          settings: updatedSettings as any,
          updatedAt: new Date(),
        })
        .where(eq(organizations.id, organizationId));

      return { success: true, message: "Organization customization settings saved successfully!" };
    }
  } catch (error: any) {
    console.error("Failed to update customization settings:", error);
    return { success: false, message: error?.message || "Database update failed." };
  }
}

/**
 * Checks if the organization-level "Show Only Active SKU Counts" inventory setting is enabled.
 */
export async function getShowOnlyActiveSkuCounts(organizationId: string): Promise<boolean> {
  try {
    const config = await getCustomizationSettings(organizationId, null);
    const toggle = config.inventory.items.find((item) => item.id === "show_only_active_sku_counts");
    return Boolean(toggle?.enabled);
  } catch {
    return false;
  }
}

/**
 * Checks whether custom/non-inventory product order booking is enabled for the organization/shop.
 * Defaults to true for backwards compatibility.
 */
export async function getAllowCustomProductOrder(
  organizationId: string,
  shopId?: string | null
): Promise<boolean> {
  try {
    const config = await getCustomizationSettings(organizationId, shopId);
    const toggle = config.sales.items.find((item) => item.id === "allow_custom_product_order");
    return toggle ? Boolean(toggle.enabled) : true;
  } catch {
    return true;
  }
}

/**
 * Checks whether custom/non-inventory billed items (including exempt Lenses)
 * should be automatically ingested into store inventory as negative-stock CUST-... items.
 * Defaults to `false` for all organizations, and requires `allow_custom_product_order` to be ON.
 */
export async function getAutoAddCustomItemsToInventory(
  organizationId: string,
  shopId?: string | null
): Promise<boolean> {
  try {
    const config = await getCustomizationSettings(organizationId, shopId);
    const allowCustomToggle = config.sales.items.find(
      (item) => item.id === "allow_custom_product_order"
    );
    const autoAddToggle = config.sales.items.find(
      (item) => item.id === "auto_add_custom_items_to_inventory"
    );
    const allowCustomEnabled = allowCustomToggle ? Boolean(allowCustomToggle.enabled) : true;
    const autoAddEnabled = autoAddToggle ? Boolean(autoAddToggle.enabled) : false;
    return resolveAutoAddCustomItemsToInventory(allowCustomEnabled, autoAddEnabled);
  } catch {
    return false;
  }
}

/**
 * Checks whether the organization-level "Cross-Store Inventory Switcher" is enabled.
 * Defaults to true for multi-store organizations.
 */
export async function getAllowCrossStoreInventoryView(
  organizationId: string
): Promise<boolean> {
  try {
    const config = await getCustomizationSettings(organizationId, null);
    const toggle = config.inventory.items.find(
      (item) => item.id === "allow_cross_store_inventory_view"
    );
    return toggle ? Boolean(toggle.enabled) : true;
  } catch {
    return true;
  }
}

/**
 * Checks whether creating a bill/invoice requires a customer mobile number.
 * Defaults to true for all existing and newly created organizations.
 */
export async function getRequireCustomerPhoneOnInvoice(
  organizationId: string,
  shopId?: string | null
): Promise<boolean> {
  try {
    const config = await getCustomizationSettings(organizationId, shopId);
    const toggle = config.invoices.items.find(
      (item) => item.id === "invoice_require_customer_phone"
    );
    return toggle ? Boolean(toggle.enabled) : true;
  } catch {
    return true;
  }
}

/**
 * Checks whether every stock unit added during stock-in must receive its own unique
 * serialized barcode/product code (`1-qty` per inventory unit). Defaults to `false`.
 */
export async function getUniqueBarcodePerStockUnit(
  organizationId: string,
  shopId?: string | null
): Promise<boolean> {
  try {
    const config = await getCustomizationSettings(organizationId, shopId);
    const toggle = config.inventory.items.find(
      (item) => item.id === "unique_barcode_per_stock_unit"
    );
    return Boolean(toggle?.enabled);
  } catch {
    return false;
  }
}

/**
 * Checks whether Bill-to-Bill (inter-branch cost-price GST billing) is enabled
 * for a specific branch. Strictly defaults to `false` unless explicitly toggled ON
 * AND the branch ID is included in `enabledShopIds`.
 */
export async function isBillToBillEnabledForShop(
  organizationId: string,
  shopId: string
): Promise<boolean> {
  if (!organizationId || !shopId) return false;
  try {
    const config = await getCustomizationSettings(organizationId, null);
    const toggle = config.invoices.items.find(
      (item) => item.id === "enable_bill_to_bill"
    );
    if (!toggle || !toggle.enabled) return false;
    const allowedShops = Array.isArray(toggle.enabledShopIds) ? toggle.enabledShopIds : [];
    return allowedShops.includes(shopId);
  } catch {
    return false;
  }
}
