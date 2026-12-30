"use client";

import { motion } from "framer-motion";
import { MessageCircle } from "lucide-react";
import { useAutoAdvance } from "./useAutoAdvance";

/**
 * The six customer groups from services/ai-growth.service.ts. Messages are
 * shortened from the product's own templates; the chips are the fields the
 * app fills in from the customer's record.
 */
const GROUPS = [
  {
    name: "Eye test due",
    why: "Their last prescription is about a year old.",
    message: ["Hi ", "{customer}", ", it has been over a year since your last eye test at ", "{shop}", ". Come in for a check-up and see our new frames."],
  },
  {
    name: "Best customers gone quiet",
    why: "They spend well, but have not visited lately.",
    message: ["Dear ", "{customer}", ", thank you for choosing ", "{shop}", ". We have kept a private preview of our new designer frames for you."],
  },
  {
    name: "Unused store credit",
    why: "They have a balance waiting and may have forgotten it.",
    message: ["Hi ", "{customer}", ", you have ", "{store credit}", " to spend at ", "{shop}", ". Use it on frames, sunglasses or lenses."],
  },
  {
    name: "Ready for better lenses",
    why: "Their age or past lenses suggest a progressive upgrade.",
    message: ["Hi ", "{customer}", ", do you switch between screens and reading? Visit ", "{shop}", " for a free progressive lens fitting review."],
  },
  {
    name: "Frame fit check",
    why: "A high cylinder power needs the frame to sit straight.",
    message: ["Dear ", "{customer}", ", your lenses work best when the frame sits right. Drop in to ", "{shop}", " for a free adjustment."],
  },
  {
    name: "Not seen in six months",
    why: "Win them back before they buy somewhere else.",
    message: ["Hi ", "{customer}", ", we have missed you at ", "{shop}", ". Here is a welcome-back offer on your next pair."],
  },
];

export default function GrowthExplorer() {
  const { ref, active, pick } = useAutoAdvance<HTMLDivElement>(GROUPS.length, 4200);

  return (
    <div ref={ref} data-accent="rose" className="grid gap-3.5 lg:grid-cols-[1.25fr_0.75fr]">
      <ul className="grid gap-2 sm:grid-cols-2">
        {GROUPS.map((group, i) => {
          const on = i === active;
          return (
            <li key={group.name}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => pick(i)}
                data-glow
                data-accent="rose"
                className="lp-card flex h-full w-full cursor-pointer flex-col p-3.5 text-left"
              >
                {on && (
                  <motion.span
                    layoutId="growth-group"
                    className="absolute inset-0 -z-10 rounded-[0.95rem] border-2 border-[var(--accent)] bg-[var(--soft)]"
                    transition={{ type: "spring", stiffness: 380, damping: 34 }}
                  />
                )}
                <span className={`block text-[15px] font-semibold tracking-[-0.01em] transition-colors ${on ? "text-[var(--ink)]" : "text-slate-900"}`}>
                  {group.name}
                </span>
                <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-600">{group.why}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="lp-card order-first flex flex-col p-4 lg:order-last" data-accent="teal">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ink)]">
          <MessageCircle className="size-4" aria-hidden="true" />
          WhatsApp message, ready to send
        </p>
        <div className="mt-3 grid flex-1 rounded-xl bg-[var(--soft)] p-3">
          {GROUPS.map((group, i) => (
            <p
              key={group.name}
              aria-hidden={i !== active}
              className={`self-start rounded-xl rounded-tl-sm bg-white p-3 text-sm leading-relaxed text-slate-800 [grid-area:1/1] transition-[opacity,transform,filter] duration-500 ${
                i === active ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0 blur-[4px]"
              }`}
            >
              {group.message.map((part, n) =>
                part.startsWith("{") ? (
                  <span key={n} className="rounded bg-[#e3edff] px-1 py-0.5 text-[13px] font-medium text-[#1d4ed8]">
                    {part.slice(1, -1)}
                  </span>
                ) : (
                  part
                )
              )}
            </p>
          ))}
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-slate-600">
          You pick the customers and edit the words. Anyone messaged in the last
          14 days is left out.
        </p>
      </div>
    </div>
  );
}
