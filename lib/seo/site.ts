/**
 * Single source of truth for every SEO / GEO / AEO surface.
 *
 * Every metadata block, sitemap entry, robots rule, JSON-LD node and llms.txt
 * line imports from here — no hardcoded URLs anywhere else in the codebase.
 */

const PRODUCTION_URL = "https://opticalmanager.in";

function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  // Never leak localhost into a production canonical.
  if (process.env.NODE_ENV === "development") return "http://localhost:3000";
  return PRODUCTION_URL;
}

export const SITE_URL = resolveSiteUrl();
export const SITE_NAME = "Optical Manager";
export const SITE_LOCALE = "en_IN";
export const SITE_LANGUAGE = "en-IN";

export const SITE_TITLE =
  "Optical Manager — Optical Store Billing, Inventory & Patient CRM Software";

export const SITE_DESCRIPTION =
  "Optical Manager is cloud software for optical stores and eye clinics in India — GST billing & POS, frame and lens inventory, patient prescriptions, and WhatsApp receipts in one platform.";

/** Bump when landing copy changes so sitemap <lastmod> stays truthful. */
export const CONTENT_LAST_MODIFIED = new Date("2026-12-30T00:00:00.000Z");

export const CONTACT = {
  email: "support@opticalmanager.in",
  phonePrimary: "+91-81789-62366",
  phoneSecondary: "+91-76781-06554",
  whatsappPrimary: "918178962366",
  whatsappSecondary: "917678106554",
  addressLocality: "New Delhi",
  addressRegion: "Delhi",
  addressCountry: "IN",
} as const;

/** Only real, verified profiles. Never add a placeholder handle. */
export const SOCIAL_PROFILES = [
  "https://www.linkedin.com/company/optical-manager/about/",
] as const;

export const PUBLIC_ROUTES = [
  { path: "/", label: "Home", changeFrequency: "weekly", priority: 1 },
  { path: "/how-it-works", label: "How it works", changeFrequency: "monthly", priority: 0.8 },
  { path: "/pricing", label: "Pricing", changeFrequency: "monthly", priority: 0.9 },
  { path: "/faq", label: "FAQ", changeFrequency: "monthly", priority: 0.7 },
  { path: "/about", label: "About", changeFrequency: "yearly", priority: 0.5 },
  {
    path: "/privacy-policy",
    label: "Privacy Policy",
    changeFrequency: "yearly",
    priority: 0.3,
  },
  {
    path: "/terms-of-service",
    label: "Terms of Service",
    changeFrequency: "yearly",
    priority: 0.3,
  },
] as const;

/** Absolute URL helper — keeps canonical/OG/sitemap strings consistent. */
export function absoluteUrl(path: string): string {
  if (!path || path === "/") return SITE_URL;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
