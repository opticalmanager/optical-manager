import Link from "next/link";
import { SITE_NAME, CONTACT, SOCIAL_PROFILES } from "@/lib/seo/site";

const NAV = [
  { label: "Features", href: "/#features" },
  { label: "Pricing", href: "/pricing" },
  { label: "FAQ", href: "/faq" },
  { label: "About", href: "/about" },
  { label: "Contact", href: "/#contact" },
];

/**
 * Shared chrome for the indexable marketing pages (`/pricing`, `/faq`, `/about`).
 *
 * Server-rendered on purpose: these pages exist to be crawled and cited, so
 * they ship zero framer-motion and zero client JS for navigation. The landing
 * page keeps its own richer client chrome.
 */
export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/85 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-extrabold tracking-tight text-slate-900"
          >
            <span className="grid size-7 place-items-center rounded-lg bg-[#2563eb] text-[11px] font-black text-white">
              OM
            </span>
            <span className="hidden sm:inline">{SITE_NAME}</span>
          </Link>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-1">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="rounded-lg px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50"
            >
              Sign In
            </Link>
            <Link
              href="/signup"
              className="rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm shadow-blue-500/20 transition-colors hover:bg-blue-700"
            >
              Start 14-day trial
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-slate-200 bg-slate-950 text-slate-400 print:hidden">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-sm font-extrabold text-white">{SITE_NAME}</p>
              <p className="mt-2 text-xs leading-relaxed">
                Cloud software for optical stores, eye clinics and opticians in
                India — GST billing, frame and lens inventory, patient
                prescriptions and WhatsApp receipts.
              </p>
            </div>

            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-200">
                Product
              </p>
              <ul className="mt-3 space-y-2 text-xs">
                <li>
                  <Link href="/#features" className="hover:text-white">
                    Features
                  </Link>
                </li>
                <li>
                  <Link href="/pricing" className="hover:text-white">
                    Pricing
                  </Link>
                </li>
                <li>
                  <Link href="/faq" className="hover:text-white">
                    FAQ
                  </Link>
                </li>
                <li>
                  <Link href="/#contact" className="hover:text-white">
                    Book a demo
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-200">
                Company
              </p>
              <ul className="mt-3 space-y-2 text-xs">
                <li>
                  <Link href="/about" className="hover:text-white">
                    About
                  </Link>
                </li>
                <li>
                  <Link href="/privacy-policy" className="hover:text-white">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link href="/terms-of-service" className="hover:text-white">
                    Terms of Service
                  </Link>
                </li>
                {SOCIAL_PROFILES.map((href) => (
                  <li key={href}>
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-white"
                    >
                      LinkedIn
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-200">
                Contact
              </p>
              <ul className="mt-3 space-y-2 text-xs">
                <li>
                  <a href={`mailto:${CONTACT.email}`} className="hover:text-white">
                    {CONTACT.email}
                  </a>
                </li>
                <li>
                  <a
                    href={`tel:${CONTACT.phonePrimary.replace(/-/g, "")}`}
                    className="hover:text-white"
                  >
                    {CONTACT.phonePrimary}
                  </a>
                </li>
                <li>
                  <a
                    href={`tel:${CONTACT.phoneSecondary.replace(/-/g, "")}`}
                    className="hover:text-white"
                  >
                    {CONTACT.phoneSecondary}
                  </a>
                </li>
                <li>
                  {CONTACT.addressLocality}, {CONTACT.addressRegion}, India
                </li>
              </ul>
            </div>
          </div>

          <p className="mt-8 border-t border-slate-800 pt-6 text-[11px]">
            © {new Date().getFullYear()} {SITE_NAME}. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
