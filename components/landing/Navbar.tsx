"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_LINKS } from "@/lib/seo/nav";
import TrialButton from "./TrialButton";

/**
 * Navbar shared by every public page. CSS transitions only, no framer-motion,
 * so the crawlable pages (/pricing, /faq, /about, /how-it-works) stay light.
 *
 * The bar narrows into a floating capsule once the page scrolls, and one pill
 * slides between links to mark the hovered or current one.
 */
export default function Navbar() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Mark "Features" and "Eva AI" while their sections are on screen.
  useEffect(() => {
    if (pathname !== "/") return;
    const targets = NAV_LINKS.filter((l) => l.href.startsWith("/#")).flatMap(
      (l) => document.getElementById(l.href.slice(2)) ?? []
    );
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const href = `/#${entry.target.id}`;
          setSection((current) =>
            entry.isIntersecting ? href : current === href ? null : current
          );
        }
      },
      { rootMargin: "-45% 0px -50% 0px" }
    );
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, [pathname]);

  const current = pathname === "/" ? section : pathname;

  const movePill = useCallback((target: HTMLElement | null) => {
    const pill = pillRef.current;
    if (!pill) return;
    if (!target) {
      pill.style.opacity = "0";
      return;
    }
    pill.style.opacity = "1";
    pill.style.width = `${target.offsetWidth}px`;
    pill.style.transform = `translateX(${target.offsetLeft}px)`;
  }, []);

  const restPill = useCallback(() => {
    movePill(
      listRef.current?.querySelector<HTMLElement>('[aria-current="true"], [aria-current="page"]')
        ?.parentElement ?? null
    );
  }, [movePill]);

  useEffect(restPill, [current, restPill]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const desktop = window.matchMedia("(min-width: 1024px)");
    const onDesktop = () => desktop.matches && setOpen(false);
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    desktop.addEventListener("change", onDesktop);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", onDesktop);
    };
  }, [open]);

  const raised = scrolled || open;

  return (
    <>
      <header className="sticky top-0 z-50 h-16 px-2 pt-2 sm:px-4 print:hidden">
        <div
          className={`relative mx-auto rounded-[1.75rem] border transition-[max-width,background-color,border-color,box-shadow] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            raised
              ? "max-w-5xl border-[#dbe5f3] bg-white/95 shadow-[0_14px_40px_-18px_rgba(15,23,42,0.32)] backdrop-blur-xl"
              : "max-w-7xl border-transparent bg-transparent"
          }`}
        >
          <nav aria-label="Primary" className="flex h-13 items-center justify-between gap-4 pl-3 pr-2 sm:pl-4">
            <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-full">
              <Image src="/logo.svg" alt="" width={32} height={32} priority className="size-8" />
              <span className="text-[15px] font-bold tracking-[-0.02em] text-slate-900 sm:text-base">
                Optical Manager
              </span>
            </Link>

            <ul
              ref={listRef}
              onMouseLeave={restPill}
              className="relative hidden items-center lg:flex"
            >
              <span
                ref={pillRef}
                aria-hidden="true"
                className="absolute inset-y-0 left-0 rounded-full bg-[#e8effc] opacity-0 transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
              />
              {NAV_LINKS.map((link) => {
                const isCurrent = current === link.href;
                return (
                  <li
                    key={link.href}
                    className="relative"
                    onMouseEnter={(e) => movePill(e.currentTarget)}
                  >
                    <Link
                      href={link.href}
                      aria-current={isCurrent ? (link.href.includes("#") ? "true" : "page") : undefined}
                      className={`block whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium transition-colors hover:text-slate-900 ${
                        isCurrent ? "text-[#1d4ed8]" : "text-slate-600"
                      }`}
                    >
                      {link.label}
                    </Link>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center gap-1">
              <Link
                href="/login"
                className="hidden rounded-full px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:text-[#1d4ed8] sm:block"
              >
                Sign in
              </Link>
              <TrialButton
                className={`hidden h-9 cursor-pointer items-center whitespace-nowrap rounded-full bg-[#2563eb] px-4 text-sm font-semibold text-white transition hover:bg-[#1d4ed8] active:scale-[0.98] ${
                  open ? "" : "min-[380px]:inline-flex"
                }`}
              >
                Start trial
              </TrialButton>
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                aria-controls="mobile-menu"
                aria-label={open ? "Close menu" : "Open menu"}
                className="relative grid size-10 cursor-pointer place-items-center rounded-full transition-colors hover:bg-[#e8effc] lg:hidden"
              >
                <span aria-hidden="true" className="relative block h-3 w-[18px]">
                  <span
                    className={`absolute inset-x-0 h-0.5 rounded-full bg-slate-900 transition-all duration-300 ${
                      open ? "top-[5px] rotate-45" : "top-0"
                    }`}
                  />
                  <span
                    className={`absolute inset-x-0 h-0.5 rounded-full bg-slate-900 transition-all duration-300 ${
                      open ? "top-[5px] -rotate-45" : "top-2.5"
                    }`}
                  />
                </span>
              </button>
            </div>
          </nav>

          <div
            id="mobile-menu"
            inert={!open}
            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:hidden ${
              open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
            }`}
          >
            <div className="overflow-hidden">
              <ul className="border-t border-[#e6edf7] px-3 pt-2">
                {NAV_LINKS.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      onClick={() => setOpen(false)}
                      aria-current={pathname === link.href ? "page" : undefined}
                      className="block rounded-xl px-3 py-3 text-lg font-semibold tracking-[-0.01em] text-slate-900 active:bg-[#e8effc] aria-[current=page]:text-[#2563eb]"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-2 gap-2 p-3">
                <Link
                  href="/login"
                  className="grid h-12 place-items-center rounded-full border border-[#d3deed] text-sm font-semibold text-slate-900"
                >
                  Sign in
                </Link>
                <TrialButton
                  onOpen={() => setOpen(false)}
                  className="h-12 cursor-pointer rounded-full bg-[#2563eb] text-sm font-semibold text-white"
                >
                  Start trial
                </TrialButton>
              </div>
            </div>
          </div>
        </div>
      </header>

      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => setOpen(false)}
        className={`fixed inset-0 z-40 bg-slate-900/30 transition-opacity duration-300 lg:hidden print:hidden ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
    </>
  );
}
