import Link from "next/link";
import { SITE_NAME, CONTACT } from "@/lib/seo/site";

/**
 * Legal layout — server-rendered chrome.
 *
 * The previous version wrapped these static text pages in the client `Navbar`
 * and `Footer`, which pulled the whole framer-motion runtime into
 * /privacy-policy and /terms-of-service for no benefit.
 */
export default function LegalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50/50">
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/85 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-extrabold tracking-tight text-slate-900"
          >
            <span className="grid size-7 place-items-center rounded-lg bg-[#2563eb] text-[11px] font-black text-white">
              OM
            </span>
            {SITE_NAME}
          </Link>
          <Link
            href="/login"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
          >
            Sign In
          </Link>
        </div>
      </header>

      <div className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        {children}
      </div>

      <footer className="border-t border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-4xl flex-col gap-2 px-4 py-6 text-[11px] font-medium text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>
            © {new Date().getFullYear()} {SITE_NAME} · {CONTACT.addressLocality},{" "}
            {CONTACT.addressRegion}, India
          </p>
          <nav className="flex items-center gap-4">
            <Link href="/" className="transition-colors hover:text-slate-900">
              Home
            </Link>
            <Link
              href="/privacy-policy"
              className="transition-colors hover:text-slate-900"
            >
              Privacy Policy
            </Link>
            <Link
              href="/terms-of-service"
              className="transition-colors hover:text-slate-900"
            >
              Terms of Service
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
