import type { Metadata } from "next";
import CtaBand from "@/components/landing/CtaBand";
import FaqList from "@/components/landing/FaqList";
import PageHeader from "@/components/landing/PageHeader";
import { CONTAINER } from "@/components/landing/ui";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbGraph } from "@/lib/seo/schema";
import {
  ALL_FAQ,
  FAQ_CATEGORY_LABELS,
  FAQ_PAGE_ONLY,
  type FaqCategory,
} from "@/lib/seo/faq";
import { SITE_NAME, SITE_URL } from "@/lib/seo/site";

export const metadata: Metadata = {
  title: "Optical Manager FAQ — Billing, GST, Eva AI & Offline Mode",
  description:
    "Answers to common questions about Optical Manager: GST invoicing, thermal barcode label printing, prescription tracking, offline mode, multi-store setup and pricing.",
  alternates: { canonical: "/faq" },
  openGraph: {
    type: "website",
    url: "/faq",
    siteName: SITE_NAME,
    locale: "en_IN",
    title: "Optical Manager FAQ — Billing, GST, Eva AI & Offline Mode",
    description:
      "GST invoicing, thermal barcode label printing, prescription tracking, offline mode, multi-store setup and pricing.",
  },
};

const CATEGORY_ORDER: FaqCategory[] = [
  "product",
  "eva",
  "pricing",
  "compliance",
  "hardware",
  "operations",
];

const GROUPED = CATEGORY_ORDER.map((category) => ({
  category,
  label: FAQ_CATEGORY_LABELS[category],
  items: ALL_FAQ.filter((item) => item.category === category),
})).filter((group) => group.items.length > 0);

/**
 * Only the questions that are NOT marked up on the landing page are emitted
 * here — the same `FAQPage` payload on two URLs is duplicate structured data.
 */
function faqGraph() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/faq#faq`,
        mainEntity: FAQ_PAGE_ONLY.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      },
      breadcrumbGraph([
        { name: "Home", path: "/" },
        { name: "FAQ", path: "/faq" },
      ]),
    ],
  };
}

const TONES = ["sky", "mint", "peach", "blush"];

export default function FaqPage() {
  return (
    <>
      <JsonLd data={faqGraph()} />

      <PageHeader crumb="FAQ" title="Everything owners ask," accent="answered straight.">
        Billing, GST, Eva AI, barcode labels, prescriptions, offline use and
        pricing, for optical shop owners in India.
      </PageHeader>

      <div className={`${CONTAINER} space-y-9`}>
        {GROUPED.map((group, i) => (
          <section
            key={group.category}
            id={group.category}
            data-tone={TONES[i % TONES.length]}
            aria-labelledby={`faq-${group.category}`}
            className="grid scroll-mt-24 gap-4 lg:grid-cols-[0.8fr_1.6fr] lg:gap-10"
          >
            <h2
              id={`faq-${group.category}`}
              className="text-lg font-bold tracking-[-0.02em] text-slate-900 lg:pt-3"
            >
              {group.label}
            </h2>
            <FaqList items={group.items} />
          </section>
        ))}
      </div>

      <CtaBand title="Still deciding? See it live." body="We will walk you through your own daily work, on a call or on WhatsApp." />
    </>
  );
}
