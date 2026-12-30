"use client";

import { ChevronDown } from "lucide-react";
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
    <div ref={ref} className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-10">
      <ul className="divide-y divide-[#e2eaf5] border-y border-[#e2eaf5]">
        {GROUPS.map((group, i) => {
          const on = i === active;
          return (
            <li key={group.name}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => pick(i)}
                className="flex w-full cursor-pointer items-start gap-4 py-4 text-left"
              >
                <span
                  aria-hidden="true"
                  className={`mt-1 w-1 self-stretch rounded-full transition-colors duration-300 ${on ? "bg-[#2563eb]" : "bg-[#e2eaf5]"}`}
                />
                <span className="flex-1">
                  <span className={`block text-lg font-semibold tracking-[-0.015em] transition-colors ${on ? "text-[#1d4ed8]" : "text-slate-900"}`}>
                    {group.name}
                  </span>
                  <span className="mt-0.5 block text-[15px] leading-relaxed text-slate-600">{group.why}</span>
                </span>
                <ChevronDown aria-hidden="true" className={`mt-1.5 size-4 transition ${on ? "-rotate-90 text-[#2563eb]" : "-rotate-90 text-slate-300"}`} />
              </button>
            </li>
          );
        })}
      </ul>

      <div className="order-first flex flex-col justify-center rounded-3xl lg:order-last bg-[#e6f4ec] p-5 sm:p-8">
        <p className="text-sm font-semibold text-emerald-900">WhatsApp message</p>
        <div className="mt-4 grid">
          {GROUPS.map((group, i) => (
            <div
              key={group.name}
              aria-hidden={i !== active}
              className={`self-start [grid-area:1/1] transition-[opacity,transform,filter] duration-500 ${
                i === active ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0 blur-[5px]"
              }`}
            >
              <p className="rounded-2xl rounded-tl-md bg-white p-5 text-[17px] leading-relaxed text-slate-800 shadow-[0_16px_32px_-24px_rgba(6,78,59,0.6)]">
                {group.message.map((part, n) =>
                  part.startsWith("{") ? (
                    <span key={n} className="rounded-md bg-[#e3edff] px-1.5 py-0.5 text-[15px] font-medium text-[#1d4ed8]">
                      {part.slice(1, -1)}
                    </span>
                  ) : (
                    part
                  )
                )}
              </p>
            </div>
          ))}
        </div>
        <ul className="mt-6 space-y-2 text-[15px] leading-snug text-emerald-950">
          <li>You choose the customers and edit the words before it goes out.</li>
          <li>Anyone messaged in the last 14 days is left out, so nobody feels chased.</li>
        </ul>
      </div>
    </div>
  );
}
