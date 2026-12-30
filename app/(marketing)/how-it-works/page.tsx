import type { Metadata } from "next";
import { Check } from "lucide-react";
import { JsonLd } from "@/components/seo/JsonLd";
import CtaBand from "@/components/landing/CtaBand";
import { HOW_SCENES } from "@/components/landing/HowItWorksScenes";
import PageHeader from "@/components/landing/PageHeader";
import { Stage } from "@/components/landing/Reveal";
import { CONTAINER } from "@/components/landing/ui";
import { HOW_IT_WORKS } from "@/lib/seo/how-it-works";
import { howItWorksGraph } from "@/lib/seo/schema";
import { SITE_LOCALE, SITE_NAME } from "@/lib/seo/site";

const TITLE = "How Optical Manager Works — Set Up, Bill, and Grow with Eva AI";
const DESCRIPTION =
  "Four steps to run an optical shop on Optical Manager: set up your shops, bill and track orders, let Eva AI read the business, then bring customers back on WhatsApp.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/how-it-works" },
  openGraph: {
    type: "website",
    url: "/how-it-works",
    siteName: SITE_NAME,
    locale: SITE_LOCALE,
    title: TITLE,
    description: DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export default function HowItWorksPage() {
  return (
    <>
      <JsonLd data={howItWorksGraph(DESCRIPTION)} />
      <PageHeader crumb="How it works" title="How Optical Manager works," accent="in four steps.">
        Set up once and work as usual. The bills and prescriptions your staff
        already make are what Eva uses to help the business grow.
      </PageHeader>

      <ol className={`${CONTAINER} lp-stack space-y-5 pt-2`}>
        {HOW_IT_WORKS.map((step, i) => {
          const Scene = HOW_SCENES[step.id];
          return (
            <li key={step.id} id={step.id} className="scroll-mt-24" style={{ "--i": i } as React.CSSProperties}>
              <article className="grid overflow-hidden rounded-3xl border border-[#d5e2f5] bg-white shadow-[0_-12px_40px_-28px_rgba(30,64,175,0.45)] lg:min-h-[540px] lg:grid-cols-2">
                <div className="flex flex-col justify-center p-6 sm:p-10 lg:p-14">
                  <span className="text-lg font-semibold text-[#2563eb]">Step {i + 1}</span>
                  <h2 className="mt-2 text-balance text-3xl font-bold leading-[1.12] tracking-[-0.03em] text-slate-900 sm:text-4xl">
                    {step.title}
                  </h2>
                  <p className="mt-4 text-lg leading-relaxed text-slate-600">{step.body}</p>
                  <ul className="mt-6 space-y-3">
                    {step.points.map((point) => (
                      <li key={point} className="flex items-start gap-3 text-base text-slate-800">
                        <Check className="mt-1 size-4 shrink-0 text-[#2563eb]" aria-hidden="true" />
                        {point}
                      </li>
                    ))}
                  </ul>
                </div>
                <Stage className="flex items-center bg-[#eaf2ff] p-5 sm:p-10">
                  <Scene />
                </Stage>
              </article>
            </li>
          );
        })}
      </ol>

      <CtaBand />
    </>
  );
}
