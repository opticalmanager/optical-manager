"use client";

import Image from "next/image";
import { Check, FileText, Mic, Paperclip } from "lucide-react";
import { useAutoAdvance } from "./useAutoAdvance";

/**
 * What Eva does with four kinds of request. The wording describes the shape
 * of a real answer and never shows figures, because those come from the
 * shop's own records.
 */
const SCENES = [
  {
    tab: "Ask",
    ask: "Compare revenue, invoices and pending dues across all shops this month.",
    reads: ["Sales", "Invoices", "Dues"],
    answer: "A side by side table of your shops for the month, with the dates and shops it covers written on top.",
  },
  {
    tab: "Scan a bill",
    ask: "Here is today's supplier bill. Add it to the main shop.",
    attachment: "Photo of a supplier bill",
    reads: ["The bill", "Vendors", "Stock"],
    answer: "Every item, quantity, rate and GST from the photo, laid out as a purchase for you to check.",
    approve: "Purchase ready for approval",
  },
  {
    tab: "Move stock",
    ask: "Which frames are not selling? Move them to the other branch.",
    reads: ["Stock age", "Sales", "Both shops"],
    answer: "The slow frames, and a stock transfer filled in with the items and the two shops.",
    approve: "Transfer ready for approval",
  },
  {
    tab: "Morning briefing",
    ask: "What needs my attention today?",
    reads: ["Yesterday's sales", "Late orders", "Low stock", "Dues"],
    answer: "Yesterday's sales and collections, then the late orders, the fast sellers running out and the dues to chase.",
  },
];

export default function EvaDemo() {
  const { ref, active, pick } = useAutoAdvance<HTMLDivElement>(SCENES.length, 5200);

  return (
    <div ref={ref} className="rounded-3xl border border-[#cfdef5] bg-white p-3 shadow-[0_40px_80px_-48px_rgba(30,64,175,0.6)] sm:p-4">
      <div className="flex gap-1 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Examples of what Eva does">
        {SCENES.map((scene, i) => (
          <button
            key={scene.tab}
            type="button"
            aria-pressed={i === active}
            onClick={() => pick(i)}
            className={`shrink-0 cursor-pointer rounded-full px-3.5 py-2 text-sm font-semibold transition-colors ${
              i === active ? "bg-[#e3edff] text-[#1d4ed8]" : "text-slate-500 hover:text-slate-900"
            }`}
          >
            {scene.tab}
          </button>
        ))}
      </div>

      <div className="mt-3 grid rounded-2xl bg-[#f5f8fd] p-4 sm:p-6">
        {SCENES.map((scene, i) => {
          const on = i === active;
          return (
            <div
              key={scene.tab}
              aria-hidden={!on}
              data-active={on}
              data-seen={on}
              className={`lp-stage flex flex-col gap-4 [grid-area:1/1] ${on ? "" : "invisible"}`}
            >
              {/* Remounting on activation restarts the entrance animations. */}
              <div key={String(on)} className="contents">
                <div className="lp-a-rise ml-auto max-w-[88%] rounded-2xl rounded-br-md bg-[#2563eb] px-4 py-3 text-[15px] leading-snug text-white">
                  {scene.attachment && (
                    <span className="mb-2 flex items-center gap-2 rounded-lg bg-white/15 px-2.5 py-1.5 text-[13px]">
                      <FileText className="size-4" aria-hidden="true" />
                      {scene.attachment}
                    </span>
                  )}
                  {scene.ask}
                </div>

                <div className="flex items-start gap-3">
                  <Image src="/images/eva/eva-mascot-sm.png" alt="" width={36} height={36} className="size-9 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-center gap-1.5 pt-1.5 text-[13px] text-slate-500">
                      <span>Eva reads</span>
                      {scene.reads.map((source, n) => (
                        <span
                          key={source}
                          className="lp-a-pop rounded-full border border-[#cfdef5] bg-white px-2.5 py-0.5 font-medium text-slate-700"
                          style={{ animationDelay: `${450 + n * 220}ms` }}
                        >
                          {source}
                        </span>
                      ))}
                    </div>
                    <p
                      className="lp-a-focus rounded-2xl rounded-tl-md border border-[#dfe7f2] bg-white px-4 py-3 text-[15px] leading-relaxed text-slate-800"
                      style={{ animationDelay: "1350ms" }}
                    >
                      {scene.answer}
                    </p>
                    {scene.approve && (
                      <div
                        className="lp-a-rise flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#b9d0f7] bg-[#eef4ff] py-2.5 pl-4 pr-2.5"
                        style={{ animationDelay: "1900ms" }}
                      >
                        <span className="text-sm font-semibold text-slate-900">{scene.approve}</span>
                        <span className="flex items-center gap-1.5 rounded-full bg-[#2563eb] px-3.5 py-1.5 text-sm font-semibold text-white">
                          <Check className="size-4" aria-hidden="true" />
                          Approve
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div aria-hidden="true" className="mt-3 flex items-center gap-3 rounded-2xl border border-[#dfe7f2] px-4 py-3 text-[15px] text-slate-500">
        <Paperclip className="size-4" />
        <span className="flex-1 truncate">Type, speak, or attach a bill</span>
        <Mic className="size-4 text-[#2563eb]" />
      </div>
    </div>
  );
}
