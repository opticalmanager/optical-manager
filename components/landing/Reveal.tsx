"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import "./landing.css";

/**
 * Pulls content into focus the first time it scrolls into view.
 *
 * The server HTML is fully visible. Only elements that start below the fold
 * are hidden, and only after hydration, so crawlers, no-JS visitors and the
 * LCP element never wait for an animation. Writes to the DOM node directly:
 * zero React re-renders.
 */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;

    el.dataset.state = "pending";
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        el.dataset.state = "in";
        io.disconnect();
      },
      { rootMargin: "0px 0px -8% 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`lp-reveal ${className}`}
      style={{ "--lp-delay": `${delay}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}

/** Starts the `lp-a-*` animations inside it on first view; loops pause off screen. */
export function Stage({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        el.dataset.active = String(entry.isIntersecting);
        if (entry.isIntersecting) el.dataset.seen = "true";
      },
      { threshold: 0.2 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} data-active="false" className={`lp-stage ${className}`}>
      {children}
    </div>
  );
}
