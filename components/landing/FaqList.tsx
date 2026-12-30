import { Plus } from "lucide-react";
import type { FaqItem } from "@/lib/seo/faq";
import "./landing.css";

/**
 * Accordion used on `/`, `/faq` and `/pricing`. Native `<details>`: no
 * JavaScript, keyboard accessible, and every answer is in the HTML.
 */
export default function FaqList({ items, name }: { items: FaqItem[]; name?: string }) {
  return (
    <div className="lp-faq divide-y divide-[#dfe7f2] border-y border-[#dfe7f2]">
      {items.map((item) => (
        <details key={item.question} name={name} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 [&::-webkit-details-marker]:hidden">
            <h3 className="text-base font-semibold tracking-[-0.01em] text-slate-900 transition-colors group-open:text-[#1d4ed8] sm:text-lg">
              {item.question}
            </h3>
            <Plus aria-hidden="true" className="size-5 shrink-0 text-[#2563eb] transition-transform duration-300 group-open:rotate-45" />
          </summary>
          <p className="max-w-2xl pb-6 pr-6 text-base leading-relaxed text-slate-600">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}
