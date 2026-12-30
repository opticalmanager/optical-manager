import { Reveal } from "./Reveal";
import { CONTAINER, SectionHeading } from "./ui";
import GrowthExplorer from "./GrowthExplorer";

export default function GrowthSection() {
  return (
    <section id="growth" aria-labelledby="growth-heading" className="scroll-mt-20 bg-white py-16 sm:py-24">
      <div className={CONTAINER}>
        <div className="grid gap-5 lg:grid-cols-2 lg:items-end lg:gap-16">
          <SectionHeading id="growth-heading" align="left" title="Less typing is half of it." accent="More customers coming back is the other half." />
          <Reveal delay={80}>
            <p className="text-base leading-relaxed text-slate-600 sm:text-lg">
              The AI Growth Copilot sits next to Eva in the owner panel. It goes
              through your bills and prescriptions, finds people with a real
              reason to visit, and writes the message for each group.
            </p>
          </Reveal>
        </div>
        <Reveal className="mt-10 lg:mt-14">
          <GrowthExplorer />
        </Reveal>
      </div>
    </section>
  );
}
