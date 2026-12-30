import { Reveal } from "./Reveal";
import { Section, SectionHeading } from "./ui";
import GrowthExplorer from "./GrowthExplorer";

export default function GrowthSection() {
  return (
    <Section id="growth" tone="blush">
      <SectionHeading id="growth-heading" title="Your next sale" accent="is already in your customer list.">
        The AI Growth Copilot reads your bills and prescriptions, finds who has
        a real reason to come back, and writes the message for you.
      </SectionHeading>
      <Reveal className="mt-7 lg:mt-9">
        <GrowthExplorer />
      </Reveal>
    </Section>
  );
}
