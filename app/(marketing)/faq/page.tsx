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

export default function FaqPage() {
  return (
    <>
      <JsonLd data={faqGraph()} />

      <PageHeader crumb="FAQ" title="Questions about Optical Manager," accent="answered plainly.">
        Billing, GST, Eva AI, barcode labels, prescriptions, offline use and
        pricing, for optical shop owners in India.
      </PageHeader>

      <div className={`${CONTAINER} space-y-14 pt-4`}>
        {GROUPED.map((group) => (
          <section
            key={group.category}
            id={group.category}
            aria-labelledby={`faq-${group.category}`}
            className="grid scroll-mt-24 gap-4 lg:grid-cols-[0.8fr_1.6fr] lg:gap-16"
          >
            <h2
              id={`faq-${group.category}`}
              className="text-2xl font-bold tracking-[-0.025em] text-slate-900 lg:pt-4"
            >
              {group.label}
            </h2>
            <FaqList items={group.items} />
          </section>
        ))}
      </div>

      <CtaBand title="Still not sure? See it running." body="We will show you your own daily work in it, on a call or over WhatsApp." />
    </>
  );
}
