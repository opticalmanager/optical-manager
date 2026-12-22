import type { Metadata } from "next";
import Link from "next/link";
import { Check, Minus } from "lucide-react";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbGraph } from "@/lib/seo/schema";
import { PRICING, PRICING_MATRIX } from "@/lib/seo/pricing";
import { ALL_FAQ } from "@/lib/seo/faq";
import { SITE_URL, SITE_NAME } from "@/lib/seo/site";

export const metadata: Metadata = {
  title: "Pricing — Optical Shop Billing Software at ₹499/month",
  description:
    "Optical Manager pricing: ₹499 per store per month or ₹4,999 per year. Includes GST billing, thermal barcode labels, prescription tracking, multi-store and WhatsApp receipts.",
  alternates: { canonical: "/pricing" },
  openGraph: {
    type: "website",
    url: "/pricing",
    siteName: SITE_NAME,
    locale: "en_IN",
    title: "Pricing — Optical Shop Billing Software at ₹499/month",
    description:
      "₹499 per store per month or ₹4,999 per year. GST billing, thermal barcode labels, prescription tracking, multi-store and WhatsApp receipts.",
  },
};

const PRICING_FAQ = ALL_FAQ.filter((item) => item.category === "pricing");

const INCLUDED = [
  "GST-compliant POS billing with multi-rate invoices",
  "Patient records with dioptre prescriptions (SPH, CYL, AXIS, ADD)",
  "Frame, lens and accessory inventory ledger",
  "Thermal and A4 invoice printing",
  "Offline session mode — bill without internet, sync later",
];

const NOT_INCLUDED = [
  "Thermal printer hardware (TSC / Zebra) is purchased separately",
  "WhatsApp Cloud API message charges billed by Meta",
  "Custom hardware installation or on-site training",
];

function pricingGraph() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        name: `${SITE_NAME} — Optical Store Management Software`,
        description:
          "Cloud software for optical stores in India: GST billing and POS, frame and lens inventory, patient prescriptions and WhatsApp receipts.",
        brand: { "@type": "Brand", name: SITE_NAME },
        offers: [
          {
            "@type": "Offer",
            name: PRICING.monthly.label,
            price: String(PRICING.monthly.amount),
            priceCurrency: PRICING.currency,
            availability: "https://schema.org/InStock",
            url: `${SITE_URL}/pricing`,
          },
          {
            "@type": "Offer",
            name: PRICING.annual.label,
            price: String(PRICING.annual.amount),
            priceCurrency: PRICING.currency,
            availability: "https://schema.org/InStock",
            url: `${SITE_URL}/pricing`,
          },
        ],
      },
      breadcrumbGraph([
        { name: "Home", path: "/" },
        { name: "Pricing", path: "/pricing" },
      ]),
    ],
  };
}

export default function PricingPage() {
  return (
    <>
      <JsonLd data={pricingGraph()} />

      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-6 text-[11px] font-semibold text-slate-500"
        >
          <Link href="/" className="hover:text-slate-900">
            Home
          </Link>
          <span className="mx-1.5 text-slate-300">/</span>
          <span className="text-slate-900">Pricing</span>
        </nav>

        <header className="max-w-3xl">
          <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#2563eb]">
            Pricing
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Optical Manager pricing — {PRICING.monthly.display}/month per store
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            One price per store, billed in Indian Rupees. Start with a{" "}
            {PRICING.trialDays}-day trial, then choose monthly or annual
            billing. Multi-store chains pay only for the stores they operate.
          </p>
        </header>

        {/* Plan cards */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {[PRICING.monthly, PRICING.annual].map((plan) => (
            <div
              key={plan.label}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                {plan.label}
              </p>
              <p className="mt-2 flex items-baseline gap-1.5">
                <span className="text-3xl font-black tracking-tight text-slate-900">
                  {plan.display}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  {plan.unit}
                </span>
              </p>
              <p className="mt-2 text-xs font-medium text-slate-600">
                {plan.label === "Annual"
                  ? "Two months cheaper than paying monthly."
                  : "Switch to annual billing at any time."}
              </p>
            </div>
          ))}
        </div>

        {/* Feature matrix */}
        <section className="mt-12" aria-labelledby="matrix-heading">
          <h2
            id="matrix-heading"
            className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl"
          >
            What each plan includes
          </h2>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full min-w-[520px] border-collapse text-left text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th scope="col" className="px-4 py-2.5 text-xs font-bold text-slate-700">
                    Feature
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-center text-xs font-bold text-slate-700">
                    Monthly
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-center text-xs font-bold text-slate-700">
                    Annual
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PRICING_MATRIX.map((row) => (
                  <tr key={row.feature}>
                    <th
                      scope="row"
                      className="px-4 py-2.5 text-xs font-semibold text-slate-700"
                    >
                      {row.feature}
                    </th>
                    <td className="px-4 py-2.5 text-center">
                      {row.monthly ? (
                        <Check aria-label="Included" className="mx-auto size-4 text-emerald-600" />
                      ) : (
                        <Minus aria-label="Not included" className="mx-auto size-4 text-slate-300" />
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      {row.annual ? (
                        <Check aria-label="Included" className="mx-auto size-4 text-emerald-600" />
                      ) : (
                        <Minus aria-label="Not included" className="mx-auto size-4 text-slate-300" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Included / not included */}
        <section className="mt-12 grid gap-4 sm:grid-cols-2">
          <h2 className="sr-only">What is and is not included</h2>
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-sm font-extrabold text-slate-900">
              Included in every plan
            </p>
            <ul className="mt-3 space-y-2">
              {INCLUDED.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-xs font-medium text-slate-600"
                >
                  <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <p className="text-sm font-extrabold text-slate-900">Not included</p>
            <ul className="mt-3 space-y-2">
              {NOT_INCLUDED.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-xs font-medium text-slate-600"
                >
                  <Minus className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Pricing FAQ */}
        <section className="mt-12" aria-labelledby="pricing-faq-heading">
          <h2
            id="pricing-faq-heading"
            className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl"
          >
            Pricing questions
          </h2>
          <div className="mt-4 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {PRICING_FAQ.map((item) => (
              <details key={item.question} className="group px-4 py-3.5 sm:px-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-bold text-slate-900 marker:content-none">
                  <span>{item.question}</span>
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
          <p className="mt-3 text-xs font-medium text-slate-500">
            More questions?{" "}
            <Link href="/faq" className="font-bold text-[#2563eb] hover:underline">
              Read the full FAQ
            </Link>
            .
          </p>
        </section>

        {/* CTA */}
        <section className="mt-12 rounded-2xl border border-blue-100 bg-blue-50/60 p-6 text-center">
          <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
            Try it for {PRICING.trialDays} days
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-xs font-medium text-slate-600">
            Create an account and the team activates your trial on WhatsApp.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/signup"
              className="rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-bold text-white shadow-sm shadow-blue-500/20 transition-colors hover:bg-blue-700"
            >
              Create account
            </Link>
            <Link
              href="/#contact"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition-colors hover:border-slate-300"
            >
              Book a live demo
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
