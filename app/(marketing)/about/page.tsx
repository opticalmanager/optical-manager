import type { Metadata } from "next";
import Link from "next/link";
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
    title: "Offline-first PWA",
    body: "Installable progressive web app with an offline session mode — bill when the connection drops, sync when it returns.",
  },
];

const FOUNDERS = [
  { name: "Gaurav Tiwari", role: "Co-Founder & Head of Technology" },
  { name: "Deepak Mishra", role: "Co-Founder & Head of Research & Product UI/UX" },
];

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

      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <nav
          aria-label="Breadcrumb"
          className="mb-6 text-[11px] font-semibold text-slate-500"
        >
          <Link href="/" className="hover:text-slate-900">
            Home
          </Link>
          <span className="mx-1.5 text-slate-300">/</span>
          <span className="text-slate-900">About</span>
        </nav>

        <header className="max-w-3xl">
          <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#2563eb]">
            About
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Optical Manager — optical store software built in India
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            {SITE_DESCRIPTION}
          </p>
        </header>

        <section className="mt-10" aria-labelledby="who-heading">
          <h2
            id="who-heading"
            className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl"
          >
            Who it is for
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Independent optical retailers, eye clinics, opticians and
            multi-store chains operating in India. A single-store shop runs on
            one login; a chain runs every branch from an owner account with
            separate inventory, staff and reporting per store.
          </p>
        </section>

        <section className="mt-10" aria-labelledby="what-heading">
          <h2
            id="what-heading"
            className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl"
          >
            What the product does
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {CAPABILITIES.map((cap) => (
              <div
                key={cap.title}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <h3 className="text-sm font-extrabold tracking-tight text-slate-900">
                  {cap.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {cap.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10" aria-labelledby="tech-heading">
          <h2
            id="tech-heading"
            className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl"
          >
            Technology &amp; hosting posture
          </h2>
          <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-600">
            <li className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-[#2563eb]"
              />
              <span>
                A web application built on Next.js and React, delivered as an
                installable progressive web app.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-[#2563eb]"
              />
              <span>
                Store data lives in PostgreSQL, accessed through Supabase with
                row-level security scoped per organisation.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-[#2563eb]"
              />
              <span>
                Multi-tenant isolation: every record is scoped to your
                organisation, and a store manager only sees the branch they are
                assigned to.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-[#2563eb]"
              />
              <span>
                Offline session mode keeps billing available when the
                connection drops, then syncs on reconnect.
              </span>
            </li>
          </ul>
        </section>

        <section className="mt-10" aria-labelledby="team-heading">
          <h2
            id="team-heading"
            className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl"
          >
            Who builds it
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {FOUNDERS.map((person) => (
              <div
                key={person.name}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <p className="text-sm font-extrabold tracking-tight text-slate-900">
                  {person.name}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-slate-500">
                  {person.role}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs font-medium text-slate-500">
            Based in {CONTACT.addressLocality}, {CONTACT.addressRegion}, India.
          </p>
        </section>

        <section className="mt-10" aria-labelledby="contact-heading">
          <h2
            id="contact-heading"
            className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl"
          >
            Talk to us
          </h2>
          <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <ul className="space-y-2 text-sm text-slate-700">
              <li>
                <span className="font-bold">Email:</span>{" "}
                <a
                  href={`mailto:${CONTACT.email}`}
                  className="font-semibold text-[#2563eb] hover:underline"
                >
                  {CONTACT.email}
                </a>
              </li>
              <li>
                <span className="font-bold">Phone:</span>{" "}
                <a
                  href={`tel:${CONTACT.phonePrimary.replace(/-/g, "")}`}
                  className="font-semibold text-[#2563eb] hover:underline"
                >
                  {CONTACT.phonePrimary}
                </a>{" "}
                ·{" "}
                <a
                  href={`tel:${CONTACT.phoneSecondary.replace(/-/g, "")}`}
                  className="font-semibold text-[#2563eb] hover:underline"
                >
                  {CONTACT.phoneSecondary}
                </a>
              </li>
              <li>
                <span className="font-bold">Hours:</span> Monday to Saturday,
                9:00 AM – 7:00 PM IST
              </li>
              <li>
                <span className="font-bold">Location:</span>{" "}
                {CONTACT.addressLocality}, {CONTACT.addressRegion}, India
              </li>
              {SOCIAL_PROFILES.map((href) => (
                <li key={href}>
                  <span className="font-bold">LinkedIn:</span>{" "}
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#2563eb] hover:underline"
                  >
                    Optical Manager on LinkedIn
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mt-12 rounded-2xl border border-blue-100 bg-blue-50/60 p-6 text-center">
          <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
            See the pricing
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-xs font-medium text-slate-600">
            ₹499 per store per month, or ₹4,999 per store per year.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/pricing"
              className="rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-bold text-white shadow-sm shadow-blue-500/20 transition-colors hover:bg-blue-700"
            >
              View pricing
            </Link>
            <Link
              href="/faq"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition-colors hover:border-slate-300"
            >
              Read the FAQ
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
