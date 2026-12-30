import type { ReactNode } from "react";
import { Reveal } from "./Reveal";

/** Shared class strings so every public page uses the same buttons and cards. */
export const BTN_PRIMARY =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#2563eb] px-5 text-sm font-semibold text-white shadow-[0_8px_20px_-8px_rgba(37,99,235,0.7)] transition duration-200 hover:bg-[#1d4ed8] active:scale-[0.98] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]";

export const BTN_SECONDARY =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full border border-[#d3deed] bg-white px-5 text-sm font-semibold text-slate-900 transition duration-200 hover:border-[#9db8e4] hover:bg-[#f5f8fe] active:scale-[0.98] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]";

export const CARD =
  "rounded-2xl border border-[#dfe7f2] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-20px_rgba(30,64,175,0.22)]";

export const CONTAINER = "mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8";

/** Section title in two tones: the point first, the payoff in blue. */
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
    <Reveal className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-xl"}>
      <h2
        id={id}
        className="text-balance text-[1.75rem] font-bold leading-[1.12] tracking-[-0.03em] text-slate-900 sm:text-4xl lg:text-[2.75rem]"
      >
        {title}
        {accent && <span className="text-[#2563eb]"> {accent}</span>}
      </h2>
      {children && (
        <p className="mt-4 text-pretty text-base leading-relaxed text-slate-600 sm:text-lg">
          {children}
        </p>
      )}
    </Reveal>
  );
}
