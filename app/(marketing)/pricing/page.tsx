import type { Metadata } from "next";
import Link from "next/link";
import { Check, Minus } from "lucide-react";
import CtaBand from "@/components/landing/CtaBand";
import FaqList from "@/components/landing/FaqList";
import PageHeader from "@/components/landing/PageHeader";
import PlanCards from "@/components/landing/PlanCards";
import { CONTAINER } from "@/components/landing/ui";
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

const NOT_INCLUDED =
  "TSC or Zebra printer hardware, WhatsApp Cloud API message charges billed by Meta, and on-site installation or training.";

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

      <PageHeader crumb="Pricing" title={`${PRICING.monthly.display} a month for each shop.`} accent="No charge per user.">
        Billed in Indian Rupees. Start with a {PRICING.trialDays}-day trial, then
        pay monthly or yearly, only for the shops you run.
      </PageHeader>

      <div className={`${CONTAINER} space-y-12`}>
        <PlanCards />

        <section aria-labelledby="matrix-heading" data-tone="mint" className="mx-auto max-w-3xl">
          <h2 id="matrix-heading" className="text-xl font-bold tracking-[-0.02em] text-slate-900 sm:text-2xl">
            Compare the plans
          </h2>
          <div className="mt-4 overflow-hidden rounded-2xl border border-[#d5e2f5] bg-white/85">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-[#e3edff] text-sm font-semibold text-slate-700">
                <th scope="col" className="px-3 py-2.5 sm:px-4">Feature</th>
                <th scope="col" className="w-20 px-2 py-2.5 text-center sm:w-32">Monthly</th>
                <th scope="col" className="w-20 px-2 py-2.5 text-center sm:w-32">Annual</th>
              </tr>
            </thead>
            <tbody>
              {PRICING_MATRIX.map((row) => (
                <tr key={row.feature} className="border-t border-[#e6edf7] transition-colors hover:bg-[#f0f6ff]">
                  <th scope="row" className="px-3 py-2.5 text-sm font-medium text-slate-800 sm:px-4">
                    {row.feature}
                  </th>
                  {[row.monthly, row.annual].map((included, i) => (
                    <td key={i} className="px-2 py-2.5">
                      {included ? (
                        <Check aria-label="Included" className="mx-auto size-4 text-[#2563eb]" />
                      ) : (
                        <Minus aria-label="Not included" className="mx-auto size-4 text-slate-300" />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <p className="mt-6 text-[15px] leading-relaxed text-slate-600">
            <span className="font-semibold text-slate-900">Paid separately:</span>{" "}
            {NOT_INCLUDED}
          </p>
        </section>

        <section aria-labelledby="pricing-faq-heading" data-tone="peach" className="mx-auto max-w-3xl">
          <h2 id="pricing-faq-heading" className="text-xl font-bold tracking-[-0.02em] text-slate-900 sm:text-2xl">
            Pricing questions
          </h2>
          <div className="mt-5">
            <FaqList items={PRICING_FAQ} />
          </div>
          <p className="mt-5 text-[15px] text-slate-600">
            Something else?{" "}
            <Link href="/faq" className="font-semibold text-[#1d4ed8] underline-offset-4 hover:underline">
              Read the full FAQ
            </Link>
          </p>
        </section>
      </div>

      <CtaBand />
    </>
  );
}
