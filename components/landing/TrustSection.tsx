import { ShieldCheck, Lock, Headset, BadgeCheck } from "lucide-react";
import { FadeIn, StaggerContainer, StaggerItem, TiltCard } from "./motion";

/**
 * Trust band — replaces the previous `TestimonialsSection`.
 *
 * The three "customer reviews" it contained were invented (fake names, fake
 * stores, fake cities, 5-star ratings). Shipping them would breach AGENTS.md
 * rule 14 and would make any `Review` / `AggregateRating` markup a policy
 * violation. Every statement below is verifiable against the published Terms
 * of Service, the legal pages or shipped code.
 */
const PILLARS = [
  {
    icon: BadgeCheck,
    badge: "GST",
    title: "GST-compliant by design",
    body: "Invoices support Indian GST with multiple tax rates, so frames, lenses and services can each carry their own HSN and tax rate on the same bill.",
    points: ["Multi-rate tax split per line item", "GSTIN captured per store", "Tax-ready invoice archive"],
    tone: "text-blue-600 bg-blue-50 border-blue-100",
  },
  {
    icon: Lock,
    badge: "Security",
    title: "Your data stays yours",
    body: "Every record is scoped to your organisation. Owners see every store; store managers see only the branch they are assigned to.",
    points: ["Multi-tenant isolation per organisation", "Role-based access: owner, store manager", "Per-module permission switches"],
    tone: "text-emerald-600 bg-emerald-50 border-emerald-100",
  },
  {
    icon: Headset,
    badge: "Support",
    title: "Support from the people who build it",
    body: "Reach the team directly on WhatsApp or phone during business hours. No ticket queue, no chatbot wall.",
    points: ["Mon–Sat, 9:00 AM – 7:00 PM IST", "+91 81789 62366 · +91 76781 06554", "support@opticalmanager.in"],
    tone: "text-indigo-600 bg-indigo-50 border-indigo-100",
  },
];

export default function TrustSection() {
  return (
    <section
      id="trust"
      className="relative scroll-mt-24 py-16 sm:py-20 bg-transparent border-b border-slate-200/50 overflow-hidden"
    >
      {/* Subtle Light Ambient Glow */}
      <div className="absolute top-10 right-1/4 w-96 h-96 bg-blue-100/30 rounded-full blur-3xl pointer-events-none" />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <FadeIn direction="up" className="text-center max-w-3xl mx-auto mb-12">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/60 mb-3.5 shadow-2xs">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
              Compliance &amp; Support
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl lg:text-[2.4rem] font-extrabold text-slate-900 tracking-tight leading-tight">
            Built to survive an audit and a power cut
          </h2>
          <p className="mt-3 text-sm sm:text-base text-slate-600 font-medium leading-relaxed">
            The boring guarantees that decide whether software survives in a
            real optical store — tax correctness, data isolation and a human on
            the other end of the phone.
          </p>
        </FadeIn>

        {/* Pillar Cards Grid */}
        <StaggerContainer
          staggerDelay={0.15}
          className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5"
        >
          {PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <StaggerItem key={pillar.title}>
                <TiltCard className="h-full bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs hover:shadow-xl hover:border-blue-200 transition-all duration-300 flex flex-col justify-between gap-5">
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between">
                      <div
                        className={`w-11 h-11 rounded-xl border flex items-center justify-center shadow-2xs ${pillar.tone}`}
                      >
                        <Icon className="size-5" />
                      </div>
                      <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-50 text-slate-600 border border-slate-200/80">
                        {pillar.badge}
                      </span>
                    </div>

                    <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                      {pillar.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 font-medium leading-relaxed">
                      {pillar.body}
                    </p>
                  </div>

                  <ul className="pt-3.5 border-t border-slate-100 space-y-1.5">
                    {pillar.points.map((point) => (
                      <li
                        key={point}
                        className="flex items-start gap-1.5 text-[11px] font-semibold text-slate-700"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[#2563eb]"
                        />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </TiltCard>
              </StaggerItem>
            );
          })}
        </StaggerContainer>
      </div>
    </section>
  );
}
