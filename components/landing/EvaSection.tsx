import Image from "next/image";
import { Clock3, IndianRupee, PackageMinus, TrendingDown } from "lucide-react";
import { Reveal, Stage } from "./Reveal";
import { CARD, Section, SectionHeading } from "./ui";
import EvaDemo from "./EvaDemo";

const STEPS = [
  { title: "You ask", body: "Type it, say it, or send a photo of a bill." },
  { title: "Eva reads your records", body: "Your own sales, stock, orders and dues. No guessing." },
  { title: "You approve", body: "Stock, price and payment changes wait for your tap." },
];

/** The four checks in eva/insights/anomalyEngine.ts. */
const WATCHES = [
  { icon: Clock3, label: "Orders past their delivery date" },
  { icon: PackageMinus, label: "Fast sellers running out" },
  { icon: IndianRupee, label: "Dues above your limit" },
  { icon: TrendingDown, label: "A shop's sales falling week on week" },
];

export default function EvaSection() {
  return (
    <Section id="eva" tone="peach">
      <div className="grid items-center gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12">
        <div>
          <Stage className="mb-3 w-fit">
            <div className="relative">
              <span aria-hidden="true" className="lp-a-halo absolute inset-2 rounded-full bg-[#ffc37d]/60" />
              <Image
                src="/images/eva/eva-mascot.png"
                alt="Eva, the Optical Manager AI assistant"
                width={96}
                height={96}
                className="lp-a-float relative size-20"
              />
            </div>
          </Stage>
          <SectionHeading id="eva-heading" align="left" title="Meet Eva." accent="Your shop's numbers, in plain answers.">
            Eva is the AI assistant in the owner panel. It reads what your
            staff already enter, then tells you what to fix and where to earn
            more.
          </SectionHeading>
          <Reveal delay={100}>
            <ol className="mt-5 space-y-2.5">
              {STEPS.map((step, i) => (
                <li key={step.title} className="flex gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#ffe3bd] text-[13px] font-bold text-[#9a4709]">{i + 1}</span>
                  <p className="pt-0.5 text-sm leading-relaxed text-slate-600">
                    <strong className="font-semibold text-slate-900">{step.title}.</strong> {step.body}
                  </p>
                </li>
              ))}
            </ol>
          </Reveal>
        </div>

        <Reveal delay={80}>
          <EvaDemo />
        </Reveal>
      </div>

      <Reveal className="mt-8">
        <h3 className="text-sm font-semibold text-slate-900">Eva also warns you about</h3>
        <ul className="mt-2.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {WATCHES.map(({ icon: Icon, label }) => (
            <li key={label} data-glow data-accent="amber" className={`${CARD} flex items-center gap-2.5 p-3 text-sm font-medium leading-snug text-slate-800`}>
              <span className="lp-tile"><Icon className="size-[18px]" aria-hidden="true" /></span>
              {label}
            </li>
          ))}
        </ul>
      </Reveal>
    </Section>
  );
}
