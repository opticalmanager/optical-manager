/**
 * Single source of truth for pricing.
 *
 * Imported by the landing `PricingSection`, `/pricing`, the `SoftwareApplication`
 * JSON-LD offers and `/llms.txt` — so the price can never drift between the
 * marketing page, the structured data and the legal Terms of Service.
 */
export const PRICING = {
  currency: "INR",
  currencySymbol: "₹",
  monthly: {
    amount: 499,
    display: "₹499",
    unit: "per store per month",
    unitCode: "MON",
    label: "Monthly",
  },
  annual: {
    amount: 4999,
    display: "₹4,999",
    unit: "per store per year",
    unitCode: "ANN",
    label: "Annual",
  },
  trialDays: 14,
} as const;

/** Feature matrix rows rendered on `/pricing` (server-rendered table). */
export const PRICING_MATRIX = [
  { feature: "GST-compliant POS billing & invoicing", monthly: true, annual: true },
  { feature: "Patient records with dioptre prescriptions", monthly: true, annual: true },
  { feature: "Frame & lens inventory ledger", monthly: true, annual: true },
  { feature: "Thermal & A4 invoice printing", monthly: true, annual: true },
  { feature: "Multi-store dashboard & unified reports", monthly: false, annual: true },
  { feature: "Thermal barcode label printing (81 × 12 mm)", monthly: false, annual: true },
  { feature: "Low-stock alerts & reorder tracking", monthly: false, annual: true },
  { feature: "WhatsApp Cloud API receipts", monthly: false, annual: true },
  { feature: "Multi-staff roles & module permissions", monthly: false, annual: true },
  { feature: "Offline session mode (installable PWA)", monthly: true, annual: true },
] as const;
