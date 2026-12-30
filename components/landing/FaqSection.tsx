import Link from "next/link";
import { LANDING_FAQ } from "@/lib/seo/faq";
import { CONTACT } from "@/lib/seo/site";
import { Reveal } from "./Reveal";
import { CONTAINER, SectionHeading } from "./ui";
import FaqList from "./FaqList";

/** Same `LANDING_FAQ` array as the FAQPage JSON-LD, so they always match. */
export default function FaqSection() {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-20 bg-white py-16 sm:py-24">
      <div className={`${CONTAINER} grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16`}>
        <div className="lg:sticky lg:top-28 lg:self-start">
          <SectionHeading id="faq-heading" align="left" title="Questions shop owners ask" accent="before they switch." />
          <Reveal delay={80}>
            <p className="mt-5 leading-relaxed text-slate-600">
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
    </section>
  );
}
