import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HOW_IT_WORKS } from "@/lib/seo/how-it-works";
import { Reveal, Stage } from "./Reveal";
import { BTN_SECONDARY, CONTAINER, SectionHeading } from "./ui";

/** Short version of /how-it-works for the landing page. */
export default function HowItWorksSection() {
  return (
    <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-20 bg-[#f5f8fd] py-16 sm:py-24">
      <div className={CONTAINER}>
        <SectionHeading id="how-heading" title="From first setup" accent="to customers coming back.">
          Each step feeds the next one. What staff enter at the counter is what
          Eva works with.
        </SectionHeading>

        <Stage className="mt-12">
          <div className="relative">
            <span aria-hidden="true" className="absolute left-0 right-0 top-5 hidden h-0.5 bg-[#d5e2f7] lg:block" />
            <span aria-hidden="true" className="lp-a-grow-x absolute left-0 right-0 top-5 hidden h-0.5 bg-[#2563eb] lg:block" style={{ animationDuration: "2.6s" }} />
            <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
              {HOW_IT_WORKS.map((step, i) => (
                <li key={step.id} className="relative flex gap-4 lg:block">
                  <span
                    className="lp-a-pop grid size-10 shrink-0 place-items-center rounded-full bg-[#2563eb] font-semibold text-white ring-8 ring-[#f5f8fd]"
                    style={{ animationDelay: `${i * 620}ms` }}
                  >
                    {i + 1}
                  </span>
                  <div className="lg:mt-5">
                    <h3 className="text-lg font-semibold tracking-[-0.015em] text-slate-900">{step.title}</h3>
                    <p className="mt-1 max-w-xs text-[15px] leading-relaxed text-slate-600">{step.short}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Stage>

        <Reveal className="mt-10 text-center">
          <Link href="/how-it-works" className={BTN_SECONDARY}>
            See each step
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}
