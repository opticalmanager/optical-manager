import { LANDING_FAQ } from "@/lib/seo/faq";

/**
 * Visible FAQ — server component, zero JavaScript.
 *
 * Native `<details>` gives an accessible accordion with no client bundle,
 * which is both the cheapest INP win and the most crawlable markup. The same
 * `LANDING_FAQ` array drives the `FAQPage` JSON-LD, so schema and content can
 * never drift apart.
 */
export default function FaqSection() {
  return (
    <section
      id="faq"
      className="relative scroll-mt-24 border-t border-slate-200/70 bg-gradient-to-b from-white via-slate-50/60 to-white py-16 sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14">
          {/* Left rail — heading + escape hatch */}
          <div className="lg:sticky lg:top-24 lg:self-start">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#2563eb]">
              Answers
            </span>
            <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Frequently asked questions
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
              Everything optical store owners ask before switching to Optical
              Manager — pricing, GST, offline billing, prescriptions and
              hardware.
            </p>

            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-bold text-slate-900">
                Still deciding?
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Talk to the team that builds it. We answer on WhatsApp during
                business hours (Mon–Sat, 9:00 AM – 7:00 PM IST).
              </p>
              <a
                href="#contact"
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-blue-500/20 transition-colors hover:bg-blue-700"
              >
                Book a walkthrough
                <span aria-hidden="true">→</span>
              </a>
            </div>
          </div>

          {/* Right rail — accordion */}
          <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {LANDING_FAQ.map((item) => (
              <details key={item.question} className="group px-4 py-3.5 sm:px-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-bold text-slate-900 marker:content-none sm:text-base">
                  <span>{item.question}</span>
                  <span
                    aria-hidden="true"
                    className="grid size-6 shrink-0 place-items-center rounded-full bg-blue-50 text-base leading-none text-[#2563eb] transition-transform duration-200 group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-2.5 pr-8 text-sm leading-relaxed text-slate-600">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
