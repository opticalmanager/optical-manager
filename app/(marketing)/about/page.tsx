import type { Metadata } from "next";
import CtaBand from "@/components/landing/CtaBand";
import PageHeader from "@/components/landing/PageHeader";
import { CONTAINER } from "@/components/landing/ui";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbGraph } from "@/lib/seo/schema";
import {
  SITE_URL,
  SITE_NAME,
  SITE_DESCRIPTION,
  CONTACT,
  SOCIAL_PROFILES,
} from "@/lib/seo/site";

export const metadata: Metadata = {
  title: "About Optical Manager — Optical Store Software Built in India",
  description:
    "Optical Manager is cloud software for optical stores, eye clinics and opticians in India. Built in New Delhi — GST billing, inventory, prescriptions and WhatsApp receipts.",
  alternates: { canonical: "/about" },
  openGraph: {
    type: "website",
    url: "/about",
    siteName: SITE_NAME,
    locale: "en_IN",
    title: "About Optical Manager — Optical Store Software Built in India",
    description:
      "Cloud software for optical stores, eye clinics and opticians in India. Built in New Delhi.",
  },
};

/**
 * Factual only (AGENTS.md rule 14).
 *
 * Explicitly NOT stated here: founding year, team size, customer counts,
 * awards, or any statistic that is not backed by a live database query.
 */
const CAPABILITIES = [
  {
    title: "GST billing & point of sale",
    body: "Multi-rate GST invoices with HSN per line item, thermal and A4 printing, and payment tracking at the counter.",
  },
  {
    title: "Frame & lens inventory",
    body: "A stock ledger for frames, lenses, contact lenses and accessories, with low-stock alerts and bulk inwarding.",
  },
  {
    title: "Patient & prescription records",
    body: "Right and left eye prescriptions in dioptres — sphere, cylinder, axis and add — linked to every invoice.",
  },
  {
    title: "Thermal barcode labels",
    body: "Native TSPL2 and ZPL2 output for TSC and Zebra printers, with 81 × 12 mm D-Gum flap tags as the default preset.",
  },
  {
    title: "WhatsApp receipts",
    body: "Invoices and order updates dispatched through the WhatsApp Cloud API from the billing screen.",
  },
  {
    title: "Eva AI and promotions",
    body: "An assistant that answers from shop records and prepares changes for approval, plus WhatsApp recall for customers who are due back.",
  },
  {
    title: "Offline-first PWA",
    body: "Installable progressive web app with an offline session mode — bill when the connection drops, sync when it returns.",
  },
];

const FOUNDERS = [
  { name: "Gaurav Tiwari", role: "Co-Founder & Head of Technology" },
  { name: "Deepak Mishra", role: "Co-Founder & Head of Research & Product UI/UX" },
];

const TECHNOLOGY = [
  "A web application built on Next.js and React, delivered as an installable progressive web app.",
  "Store data lives in PostgreSQL, accessed through Supabase with row-level security scoped per organisation.",
  "Every record belongs to one organisation, and a store manager only sees the branch they are assigned to.",
  "Offline session mode keeps billing available when the connection drops, then syncs on reconnect.",
];

const LINK = "font-semibold text-[#1d4ed8] underline-offset-4 hover:underline";

function aboutGraph() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "AboutPage",
        "@id": `${SITE_URL}/about#page`,
        url: `${SITE_URL}/about`,
        name: `About ${SITE_NAME}`,
        description: SITE_DESCRIPTION,
        inLanguage: "en-IN",
        about: { "@id": `${SITE_URL}/#organization` },
        isPartOf: { "@id": `${SITE_URL}/#website` },
      },
      breadcrumbGraph([
        { name: "Home", path: "/" },
        { name: "About", path: "/about" },
      ]),
    ],
  };
}

export default function AboutPage() {
  return (
    <>
      <JsonLd data={aboutGraph()} />

      <PageHeader crumb="About" title="Optical store software," accent="built in India.">
        {SITE_DESCRIPTION}
      </PageHeader>

      <div className={`${CONTAINER} space-y-4`}>
        <section aria-labelledby="who-heading" data-tone="sky" className="grid gap-3 rounded-2xl border border-[#d5e2f5] bg-white/80 p-5 sm:p-7 lg:grid-cols-[0.6fr_1.6fr] lg:gap-10">
          <h2 id="who-heading" className="text-lg font-bold tracking-[-0.02em] text-slate-900">Who it is for</h2>
          <p className="max-w-2xl text-[15px] leading-relaxed text-slate-700">
            Independent optical retailers, eye clinics, opticians and
            multi-store chains operating in India. A single-store shop runs on
            one login; a chain runs every branch from an owner account with
            separate inventory, staff and reporting per store.
          </p>
        </section>

        <section aria-labelledby="what-heading" data-tone="mint" className="grid gap-3 rounded-2xl border border-[#d5e2f5] bg-white/80 p-5 sm:p-7 lg:grid-cols-[0.6fr_1.6fr] lg:gap-10">
          <h2 id="what-heading" className="text-lg font-bold tracking-[-0.02em] text-slate-900">What it does</h2>
          <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {CAPABILITIES.map((cap) => (
              <div key={cap.title}>
                <dt className="text-[15px] font-semibold text-slate-900">{cap.title}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-slate-600">{cap.body}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="tech-heading" data-tone="peach" className="grid gap-3 rounded-2xl border border-[#d5e2f5] bg-white/80 p-5 sm:p-7 lg:grid-cols-[0.6fr_1.6fr] lg:gap-10">
          <h2 id="tech-heading" className="text-lg font-bold tracking-[-0.02em] text-slate-900">How it is built</h2>
          <ul className="max-w-2xl space-y-2 text-[15px] leading-relaxed text-slate-700">
            {TECHNOLOGY.map((line) => (
              <li key={line} className="flex items-start gap-3">
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-[#2563eb]" />
                {line}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="team-heading" data-tone="blush" className="grid gap-3 rounded-2xl border border-[#d5e2f5] bg-white/80 p-5 sm:p-7 lg:grid-cols-[0.6fr_1.6fr] lg:gap-10">
          <h2 id="team-heading" className="text-lg font-bold tracking-[-0.02em] text-slate-900">Who builds it</h2>
          <ul className="grid gap-6 sm:grid-cols-2">
            {FOUNDERS.map((person) => (
              <li key={person.name}>
                <p className="text-[15px] font-semibold text-slate-900">{person.name}</p>
                <p className="mt-0.5 text-slate-600">{person.role}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="contact-heading" data-tone="sky" className="grid gap-3 rounded-2xl border border-[#d5e2f5] bg-white/80 p-5 sm:p-7 lg:grid-cols-[0.6fr_1.6fr] lg:gap-10">
          <h2 id="contact-heading" className="text-lg font-bold tracking-[-0.02em] text-slate-900">Talk to us</h2>
          <ul className="space-y-2 text-slate-700">
            <li>
              <a href={`mailto:${CONTACT.email}`} className={LINK}>{CONTACT.email}</a>
            </li>
            {[CONTACT.phonePrimary, CONTACT.phoneSecondary].map((phone) => (
              <li key={phone}>
                <a href={`tel:${phone.replace(/-/g, "")}`} className={LINK}>{phone.replace(/-/g, " ")}</a>
              </li>
            ))}
            {SOCIAL_PROFILES.map((href) => (
              <li key={href}>
                <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>Optical Manager on LinkedIn</a>
              </li>
            ))}
            <li className="pt-1 text-slate-600">
              Monday to Saturday, 9 AM to 7 PM IST. {CONTACT.addressLocality}, India.
            </li>
          </ul>
        </section>
      </div>

      <CtaBand />
    </>
  );
}
