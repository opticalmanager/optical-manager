import { Plus } from "lucide-react";
import type { FaqItem } from "@/lib/seo/faq";
import "./landing.css";

/**
 * Accordion used on `/`, `/faq` and `/pricing`. Native `<details>`: no
 * JavaScript, keyboard accessible, and every answer is in the HTML.
 */
export default function FaqList({ items, name }: { items: FaqItem[]; name?: string }) {
  return (
    <div className="lp-faq space-y-2">
      {items.map((item) => (
        <details key={item.question} name={name} className="group rounded-xl border border-[#d5e2f5] bg-white/80 px-4 transition-[border-color,background-color] duration-300 hover:border-[#9dbdf5] hover:bg-white open:border-[#9dbdf5] open:bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3.5 [&::-webkit-details-marker]:hidden">
            <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-slate-900 transition-colors group-open:text-[#1d4ed8]">
              {item.question}
            </h3>
            <Plus aria-hidden="true" className="size-6 shrink-0 rounded-full bg-[#e3edff] p-1 text-[#1d4ed8] transition duration-300 group-open:rotate-45 group-open:bg-[#1d4ed8] group-open:text-white" />
          </summary>
          <p className="max-w-2xl pb-4 pr-6 text-[15px] leading-relaxed text-slate-600">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}
