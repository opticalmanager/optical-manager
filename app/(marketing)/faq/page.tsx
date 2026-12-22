import type { Metadata } from "next";
import Link from "next/link";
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
  title: "Optical Manager FAQ — Billing, Barcodes, GST & Offline Mode",
  description:
    "Answers to common questions about Optical Manager: GST invoicing, thermal barcode label printing, prescription tracking, offline mode, multi-store setup and pricing.",
  alternates: { canonical: "/faq" },
  openGraph: {
    type: "website",
    url: "/faq",
    siteName: SITE_NAME,
    locale: "en_IN",
    title: "Optical Manager FAQ — Billing, Barcodes, GST & Offline Mode",
    description:
      "GST invoicing, thermal barcode label printing, prescription tracking, offline mode, multi-store setup and pricing.",
  },
};

const CATEGORY_ORDER: FaqCategory[] = [
  "product",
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

      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <nav
          aria-label="Breadcrumb"
          className="mb-6 text-[11px] font-semibold text-slate-500"
        >
          <Link href="/" className="hover:text-slate-900">
            Home
          </Link>
          <span className="mx-1.5 text-slate-300">/</span>
          <span className="text-slate-900">FAQ</span>
        </nav>

        <header className="max-w-3xl">
          <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#2563eb]">
            FAQ
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Optical Manager frequently asked questions
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            Everything optical store owners ask about billing, GST, thermal
            barcode labels, prescriptions, offline mode and pricing.
          </p>
        </header>

        <div className="mt-10 space-y-10">
          {GROUPED.map((group) => (
            <section key={group.category} aria-labelledby={`faq-${group.category}`}>
              <h2
                id={`faq-${group.category}`}
                className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl"
              >
                {group.label}
              </h2>

              <div className="mt-3 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {group.items.map((item) => (
                  <details key={item.question} className="group px-4 py-3.5 sm:px-5">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 marker:content-none">
                      <h3 className="text-sm font-bold text-slate-900 sm:text-base">
                        {item.question}
                      </h3>
                      <span
                        aria-hidden="true"
                        className="grid size-6 shrink-0 place-items-center rounded-full bg-blue-50 text-base leading-none text-[#2563eb] transition-transform duration-200 group-open:rotate-45"
                      >
                        +
                      </span>
                    </summary>
                    <p className="mt-2.5 pr-8 text-sm leading-relaxed text-slate-600">
                      {item.answer}
                    </p>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>

        <section className="mt-12 rounded-2xl border border-blue-100 bg-blue-50/60 p-6 text-center">
          <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
            Still have a question?
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-xs font-medium text-slate-600">
            Ask the team directly on WhatsApp, or compare plans on the pricing
            page.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/pricing"
              className="rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-bold text-white shadow-sm shadow-blue-500/20 transition-colors hover:bg-blue-700"
            >
              See pricing
            </Link>
            <Link
              href="/#contact"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition-colors hover:border-slate-300"
            >
              Contact us
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
