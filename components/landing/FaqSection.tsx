import Link from "next/link";
import { LANDING_FAQ } from "@/lib/seo/faq";
import { CONTACT } from "@/lib/seo/site";
import { Reveal } from "./Reveal";
import { Section, SectionHeading } from "./ui";
import FaqList from "./FaqList";

/** Same `LANDING_FAQ` array as the FAQPage JSON-LD, so they always match. */
export default function FaqSection() {
  return (
    <Section id="faq" tone="blush">
      <div className="grid gap-6 lg:grid-cols-[0.7fr_1.3fr] lg:gap-12">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <SectionHeading id="faq-heading" align="left" title="Asked by owners" accent="before they switch." />
          <Reveal delay={80}>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-600">
              Not here? Read the{" "}
              <Link href="/faq" className="font-semibold text-[#1d4ed8] underline-offset-4 hover:underline">
                full FAQ
              </Link>{" "}
              or{" "}
              <a href={`https://wa.me/${CONTACT.whatsappPrimary}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#1d4ed8] underline-offset-4 hover:underline">
                ask us on WhatsApp
              </a>
              .
            </p>
          </Reveal>
        </div>
        <FaqList items={LANDING_FAQ} name="landing-faq" />
      </div>
    </Section>
  );
}
