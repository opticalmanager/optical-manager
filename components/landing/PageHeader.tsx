import type { ReactNode } from "react";
import Link from "next/link";
import { CONTAINER } from "./ui";

/** Title block of the inner public pages, with the visible breadcrumb. */
export default function PageHeader({
  crumb,
  title,
  accent,
  children,
}: {
  crumb: string;
  title: string;
  accent?: string;
  children: ReactNode;
}) {
  return (
    <header data-tone="sky" className="-mt-16 pt-16">
      <div className={`${CONTAINER} pb-8 pt-8 sm:pb-10 sm:pt-12`}>
        <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
          <Link href="/" className="hover:text-slate-900">Home</Link>
          <span aria-hidden="true" className="mx-2 text-slate-400">/</span>
          <span aria-current="page" className="text-slate-800">{crumb}</span>
        </nav>
        <h1 className="mt-3 max-w-2xl text-balance text-3xl font-bold leading-[1.12] tracking-[-0.03em] text-slate-900 sm:text-[2.5rem]">
          {title}
          {accent && <span className="lp-ink"> {accent}</span>}
        </h1>
        <p className="mt-3 max-w-xl text-pretty text-base leading-relaxed text-slate-600">{children}</p>
      </div>
    </header>
  );
}
