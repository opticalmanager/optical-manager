import type { Metadata } from "next";
import { Check } from "lucide-react";
import { JsonLd } from "@/components/seo/JsonLd";
import CtaBand from "@/components/landing/CtaBand";
import { HOW_SCENES } from "@/components/landing/HowItWorksScenes";
import PageHeader from "@/components/landing/PageHeader";
import { Stage } from "@/components/landing/Reveal";
import { CONTAINER, type Accent, type Tone } from "@/components/landing/ui";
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

const ACCENTS: Accent[] = ["blue", "teal", "amber", "rose"];
const TONES: Tone[] = ["sky", "mint", "peach", "blush"];

export default function HowItWorksPage() {
  return (
    <>
      <JsonLd data={howItWorksGraph(DESCRIPTION)} />
      <PageHeader crumb="How it works" title="From first setup to repeat sales," accent="in four steps.">
        See how Optical Manager works: set it up once and bill as usual. Eva
        turns that daily work into your next promotion.
      </PageHeader>

      <ol className={`${CONTAINER} lp-stack space-y-4`}>
        {HOW_IT_WORKS.map((step, i) => {
          const Scene = HOW_SCENES[step.id];
          return (
            <li key={step.id} id={step.id} data-tone={TONES[i]} className="scroll-mt-24" style={{ "--i": i } as React.CSSProperties}>
              <article data-accent={ACCENTS[i]} className="grid overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-[0_-10px_32px_-26px_rgba(30,64,175,0.45)] lg:min-h-[400px] lg:grid-cols-2">
                <div className="flex flex-col justify-center p-5 sm:p-8">
                  <span className="w-fit rounded-full bg-[var(--soft)] px-3 py-1 text-sm font-semibold text-[var(--ink)]">Step {i + 1}</span>
                  <h2 className="mt-3 text-balance text-2xl font-bold leading-[1.18] tracking-[-0.025em] text-slate-900">
                    {step.title}
                  </h2>
                  <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{step.body}</p>
                  <ul className="mt-4 space-y-2">
                    {step.points.map((point) => (
                      <li key={point} className="flex items-start gap-2.5 text-[15px] text-slate-800">
                        <Check className="mt-1 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                        {point}
                      </li>
                    ))}
                  </ul>
                </div>
                <Stage className="flex items-center bg-[var(--soft)] p-5 sm:p-8">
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
