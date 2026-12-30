import Link from "next/link";
import { ArrowRight, Megaphone, ReceiptText, Sparkles, Store } from "lucide-react";
import { HOW_IT_WORKS } from "@/lib/seo/how-it-works";
import { Reveal, Stage } from "./Reveal";
import { BTN_SECONDARY, CARD, delay, Section, SectionHeading, type Accent } from "./ui";

const LOOK: { icon: typeof Store; accent: Accent }[] = [
  { icon: Store, accent: "blue" },
  { icon: ReceiptText, accent: "teal" },
  { icon: Sparkles, accent: "amber" },
  { icon: Megaphone, accent: "rose" },
];

/** Short version of /how-it-works for the landing page. */
export default function HowItWorksSection() {
  return (
    <Section id="how-it-works" tone="sky">
      <SectionHeading id="how-it-works-heading" title="From first setup" accent="to repeat sales.">
        Four steps, each feeding the next. What staff enter at the counter is
        what Eva grows the business with.
      </SectionHeading>

      <Stage className="mt-7 lg:mt-9">
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {HOW_IT_WORKS.map((step, i) => {
            const { icon: Icon, accent } = LOOK[i];
            return (
              <li key={step.id} className="lp-a-rise" style={delay(i * 170)}>
                <Link href={`/how-it-works#${step.id}`} data-glow data-accent={accent} className={`${CARD} block h-full p-4`}>
                  <span className="flex items-center justify-between">
                    <span className="lp-tile"><Icon className="size-[18px]" aria-hidden="true" /></span>
                    <span className="text-sm font-semibold text-[var(--ink)]">Step {i + 1}</span>
                  </span>
                  <h3 className="mt-3 text-[15px] font-semibold tracking-[-0.01em] text-slate-900">{step.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">{step.short}</p>
                  <span aria-hidden="true" className="mt-3 block h-1 overflow-hidden rounded-full bg-[var(--soft)]">
                    <span className="lp-a-grow-x block h-full rounded-full bg-[var(--accent)]" style={delay(500 + i * 450)} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </Stage>

      <Reveal className="mt-6 text-center">
        <Link href="/how-it-works" className={BTN_SECONDARY}>
          See how it works
          <ArrowRight className="lp-arrow size-4" aria-hidden="true" />
        </Link>
      </Reveal>
    </Section>
  );
}
