import type { CSSProperties, ReactNode } from "react";
import { Reveal } from "./Reveal";

/** Shared class strings so every public page uses the same buttons and cards. */
export const BTN_PRIMARY = "lp-btn lp-btn-primary";
export const BTN_SECONDARY = "lp-btn lp-btn-secondary";
export const CARD = "lp-card";
export const CONTAINER = "mx-auto w-full max-w-6xl px-4 sm:px-6";

/** Accent families from landing.css. Each sets --accent, --soft and --line. */
export type Accent = "blue" | "teal" | "amber" | "rose";

/** Background colour the page drifts to while a section is on screen. */
export type Tone = "sky" | "mint" | "peach" | "blush";

export function Section({
  id,
  tone,
  children,
  className = "",
}: {
  id: string;
  tone: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      id={id}
      data-tone={tone}
      aria-labelledby={`${id}-heading`}
      className={`relative scroll-mt-16 py-12 sm:py-16 ${className}`}
    >
      <div className={CONTAINER}>{children}</div>
    </section>
  );
}

export function SectionHeading({
  id,
  title,
  accent,
  children,
  align = "center",
}: {
  id?: string;
  title: string;
  accent?: string;
  children?: ReactNode;
  align?: "center" | "left";
}) {
  return (
    <Reveal className={align === "center" ? "mx-auto max-w-xl text-center" : "max-w-lg"}>
      <h2
        id={id}
        className="text-balance text-2xl font-bold leading-[1.18] tracking-[-0.025em] text-slate-900 sm:text-[1.9rem]"
      >
        {title}
        {accent && <span className="lp-ink"> {accent}</span>}
      </h2>
      {children && (
        <p className="mt-2.5 text-pretty text-[15px] leading-relaxed text-slate-600">{children}</p>
      )}
    </Reveal>
  );
}

/** Sets a CSS variable the landing.css animations read as their delay. */
export const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;
