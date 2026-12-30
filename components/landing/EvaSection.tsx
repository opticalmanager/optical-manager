import Image from "next/image";
import { Clock3, IndianRupee, PackageMinus, TrendingDown } from "lucide-react";
import { Reveal, Stage } from "./Reveal";
import { CONTAINER, SectionHeading } from "./ui";
import EvaDemo from "./EvaDemo";

const STEPS = [
  { title: "You ask", body: "In plain words, by voice, or with a photo of a bill." },
  { title: "Eva reads your records", body: "Sales, stock, orders and dues from your own shops, not a guess." },
  { title: "You approve", body: "Stock, price, payment and order changes wait for your tap. Eva cannot delete anything." },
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
    <section
      id="eva"
      aria-labelledby="eva-heading"
      className="scroll-mt-16 overflow-hidden bg-[linear-gradient(180deg,#eaf2ff_0%,#dbe9ff_60%,#eaf2ff_100%)] py-16 sm:py-24"
    >
      <div className={CONTAINER}>
        <div className="grid items-center gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
          <div>
            <Stage className="mb-5 w-fit">
              <div className="relative">
                <span aria-hidden="true" className="lp-a-halo absolute inset-3 rounded-full bg-[#7fb0ff]/50" />
                <Image
                  src="/images/eva/eva-mascot.png"
                  alt="Eva, the Optical Manager AI assistant"
                  width={144}
                  height={144}
                  className="lp-a-float relative size-28 sm:size-36"
                />
              </div>
            </Stage>
            <SectionHeading id="eva-heading" align="left" title="Meet Eva." accent="Every bill in your shop, already read.">
              Eva is the AI assistant in the owner panel. Ask how business is
              going, hand over a supplier bill, or let Eva point out what needs
              you today.
            </SectionHeading>
            <Reveal delay={120}>
              <ol className="mt-7 space-y-5 border-l-2 border-[#a9c6f7] pl-5">
                {STEPS.map((step) => (
                  <li key={step.title}>
                    <h3 className="font-semibold text-slate-900">{step.title}</h3>
                    <p className="mt-0.5 text-[15px] leading-relaxed text-slate-600">{step.body}</p>
                  </li>
                ))}
              </ol>
            </Reveal>
          </div>

          <Reveal delay={80}>
            <EvaDemo />
          </Reveal>
        </div>

        <Reveal className="mt-12 lg:mt-16">
          <div className="grid gap-5 border-t border-[#b7d0f7] pt-7 lg:grid-cols-[auto_1fr] lg:items-center lg:gap-10">
            <h3 className="text-lg font-semibold tracking-[-0.015em] text-slate-900">Eva keeps watch for</h3>
            <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
              {WATCHES.map(({ icon: Icon, label }) => (
                <li key={label} className="flex items-center gap-2.5 text-[15px] font-medium text-slate-700">
                  <Icon className="size-5 shrink-0 text-[#2563eb]" aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
