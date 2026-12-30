import Link from "next/link";
import { CONTACT } from "@/lib/seo/site";
import { Reveal } from "./Reveal";
import { Section, SectionHeading } from "./ui";
import PlanCards from "./PlanCards";

export default function PricingSection() {
  return (
    <Section id="pricing" tone="peach">
        <SectionHeading id="pricing-heading" title="One price per shop." accent="No charge per user.">
          Try it for 14 days first. Add your whole team at the same price.
        </SectionHeading>
        <Reveal className="mt-7 lg:mt-8">
          <PlanCards />
        </Reveal>
        <p className="mt-5 text-center text-sm text-slate-600">
          <Link href="/pricing" className="font-semibold text-[#1d4ed8] underline-offset-4 hover:underline">
            Compare the plans line by line
          </Link>
          <span className="mx-2 text-slate-400">or</span>
          <a
            href={`https://wa.me/${CONTACT.whatsappPrimary}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-[#1d4ed8] underline-offset-4 hover:underline"
          >
            ask about ten or more shops
          </a>
        </p>
    </Section>
  );
}
