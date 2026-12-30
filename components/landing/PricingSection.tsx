import Link from "next/link";
import { CONTACT } from "@/lib/seo/site";
import { Reveal } from "./Reveal";
import { CONTAINER, SectionHeading } from "./ui";
import PlanCards from "./PlanCards";

export default function PricingSection() {
  return (
    <section id="pricing" aria-labelledby="pricing-heading" className="scroll-mt-20 bg-[#f5f8fd] py-16 sm:py-24">
      <div className={CONTAINER}>
        <SectionHeading id="pricing-heading" title="One price per shop." accent="No charge per user.">
          Try it for 14 days first. Our team sets up your access on WhatsApp.
        </SectionHeading>
        <Reveal className="mt-10 lg:mt-14">
          <PlanCards />
        </Reveal>
        <p className="mt-8 text-center text-[15px] text-slate-600">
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
      </div>
    </section>
  );
}
