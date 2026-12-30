import {
  SITE_URL,
  SITE_NAME,
  SITE_DESCRIPTION,
  CONTACT,
  SOCIAL_PROFILES,
} from "./site";
import type { FaqItem } from "./faq";
import { HOW_IT_WORKS } from "./how-it-works";

const ORG_ID = `${SITE_URL}/#organization`;
const SITE_ID = `${SITE_URL}/#website`;
const APP_ID = `${SITE_URL}/#software`;

/**
 * JSON-LD graph builders.
 *
 * Deliberately NOT emitted:
 *  - `Review` / `AggregateRating` — the testimonials on the landing page are
 *    not verifiable third-party reviews.
 *  - `Organization.sameAs` for Twitter / Facebook / Instagram — those footer
 *    links point at bare domains, not real profiles.
 *  - `LocalBusiness` — no public storefront address is published.
 */

function organization() {
  return {
    "@type": "Organization",
    "@id": ORG_ID,
    name: SITE_NAME,
    url: SITE_URL,
    logo: { "@type": "ImageObject", url: `${SITE_URL}/logo.svg` },
    description: SITE_DESCRIPTION,
    email: CONTACT.email,
    telephone: CONTACT.phonePrimary,
    address: {
      "@type": "PostalAddress",
      addressLocality: CONTACT.addressLocality,
      addressRegion: CONTACT.addressRegion,
      addressCountry: CONTACT.addressCountry,
    },
    areaServed: { "@type": "Country", name: "India" },
    contactPoint: [
      {
        "@type": "ContactPoint",
        telephone: CONTACT.phonePrimary,
        contactType: "sales",
        email: CONTACT.email,
        areaServed: "IN",
        availableLanguage: ["en", "hi"],
      },
    ],
    sameAs: [...SOCIAL_PROFILES],
  };
}

function website() {
  return {
    "@type": "WebSite",
    "@id": SITE_ID,
    url: SITE_URL,
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    inLanguage: "en-IN",
    publisher: { "@id": ORG_ID },
  };
}

function softwareApplication() {
  return {
    "@type": "SoftwareApplication",
    "@id": APP_ID,
    name: SITE_NAME,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Optical Retail Management",
    operatingSystem: "Web browser (installable PWA)",
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    inLanguage: "en-IN",
    publisher: { "@id": ORG_ID },
    featureList: [
      "GST-compliant billing and point of sale",
      "Frame and lens inventory ledger",
      "Patient records with dioptre prescriptions",
      "Thermal barcode label printing (TSC and Zebra, 81 × 12 mm)",
      "WhatsApp Cloud API receipts",
      "Multi-store, multi-tenant management",
      "Offline billing with sync",
      "Purchase entry with supplier bill scanning",
      "Eva AI assistant for sales, stock, order and dues questions",
      "AI Growth Copilot for WhatsApp customer recall",
    ],
    offers: [
      {
        "@type": "Offer",
        name: "Monthly Plan",
        price: "499",
        priceCurrency: "INR",
        availability: "https://schema.org/InStock",
        url: `${SITE_URL}/pricing`,
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: "499",
          priceCurrency: "INR",
          unitCode: "MON",
          unitText: "per store per month",
        },
      },
      {
        "@type": "Offer",
        name: "Annual Plan",
        price: "4999",
        priceCurrency: "INR",
        availability: "https://schema.org/InStock",
        url: `${SITE_URL}/pricing`,
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: "4999",
          priceCurrency: "INR",
          unitCode: "ANN",
          unitText: "per store per year",
        },
      },
    ],
  };
}

function faqPage(items: FaqItem[]) {
  return {
    "@type": "FAQPage",
    "@id": `${SITE_URL}/#faq`,
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}

export function landingGraph(faq: FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@graph": [organization(), website(), softwareApplication(), faqPage(faq)],
  };
}

export function breadcrumbGraph(crumbs: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: `${SITE_URL}${crumb.path === "/" ? "" : crumb.path}`,
    })),
  };
}

/** `/how-it-works`: the same four steps the page shows, as a HowTo. */
export function howItWorksGraph(description: string) {
  const url = `${SITE_URL}/how-it-works`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "HowTo",
        "@id": `${url}#howto`,
        name: `How ${SITE_NAME} works`,
        description,
        inLanguage: "en-IN",
        isPartOf: { "@id": SITE_ID },
        step: HOW_IT_WORKS.map((step, index) => ({
          "@type": "HowToStep",
          position: index + 1,
          name: step.title,
          text: step.body,
          url: `${url}#${step.id}`,
        })),
      },
      breadcrumbGraph([
        { name: "Home", path: "/" },
        { name: "How it works", path: "/how-it-works" },
      ]),
    ],
  };
}
