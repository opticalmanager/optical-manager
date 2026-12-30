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
    <header className="-mt-16 bg-[linear-gradient(180deg,#dfeaff_0%,#f1f6ff_70%,#ffffff_100%)] pt-16">
      <div className={`${CONTAINER} pb-12 pt-10 sm:pb-16 sm:pt-16`}>
        <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
          <Link href="/" className="hover:text-slate-900">Home</Link>
          <span aria-hidden="true" className="mx-2 text-slate-400">/</span>
          <span aria-current="page" className="text-slate-800">{crumb}</span>
        </nav>
        <h1 className="mt-5 max-w-3xl text-balance text-4xl font-bold leading-[1.08] tracking-[-0.035em] text-slate-900 sm:text-5xl lg:text-6xl">
          {title}
          {accent && <span className="text-[#2563eb]"> {accent}</span>}
        </h1>
        <p className="mt-5 max-w-2xl text-pretty text-lg leading-relaxed text-slate-600">{children}</p>
      </div>
    </header>
  );
}
