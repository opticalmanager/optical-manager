import Image from "next/image";
import Link from "next/link";
import { CONTACT, SITE_NAME, SOCIAL_PROFILES } from "@/lib/seo/site";
import { FOOTER_LINKS } from "@/lib/seo/nav";
import { InstallAppButton } from "./InstallAppButton";

const LINK = "text-sm text-slate-400 transition-colors hover:text-white";

/** Footer shared by every public page. Server component. */
export default function Footer() {
  return (
    <footer className="bg-[#0b1530] text-white print:hidden">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid gap-10 lg:grid-cols-[1.3fr_2fr]">
          <div>
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-full bg-white">
                <Image src="/logo.svg" alt="" width={32} height={32} className="size-8" />
              </span>
              <span className="text-lg font-bold tracking-[-0.02em]">{SITE_NAME}</span>
            </div>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">
              Billing, stock, prescriptions and promotions for optical stores
              and eye clinics in India.
            </p>
            <div className="mt-5">
              <InstallAppButton variant="footer" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-[1.1fr_1fr_0.8fr_1.4fr]">
            {FOOTER_LINKS.map((column) => (
              <nav key={column.title} aria-label={column.title}>
                <p className="text-sm font-semibold">{column.title}</p>
                <ul className="mt-3 space-y-2.5">
                  {column.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} className={LINK}>
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
            <div className="col-span-2 sm:col-span-1">
              <p className="text-sm font-semibold">Contact</p>
              <ul className="mt-3 space-y-2.5">
                <li>
                  <a href={`https://wa.me/${CONTACT.whatsappPrimary}`} target="_blank" rel="noopener noreferrer" className={LINK}>
                    WhatsApp us
                  </a>
                </li>
                <li>
                  <a href={`tel:${CONTACT.phonePrimary.replace(/-/g, "")}`} className={LINK}>
                    {CONTACT.phonePrimary.replace(/-/g, " ")}
                  </a>
                </li>
                <li>
                  <a href={`mailto:${CONTACT.email}`} className={`${LINK} sm:whitespace-nowrap`}>
                    {CONTACT.email}
                  </a>
                </li>
                {SOCIAL_PROFILES.map((href) => (
                  <li key={href}>
                    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
                      LinkedIn
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <p className="mt-12 border-t border-white/10 pt-6 text-sm text-slate-400">
          © {new Date().getFullYear()} {SITE_NAME}. Made in {CONTACT.addressLocality}, India.
        </p>
      </div>
    </footer>
  );
}
