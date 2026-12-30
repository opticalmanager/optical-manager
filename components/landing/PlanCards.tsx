import { Check } from "lucide-react";
import { PRICING, PRICING_MATRIX } from "@/lib/seo/pricing";
import TrialButton from "./TrialButton";
import { BTN_PRIMARY, BTN_SECONDARY } from "./ui";

const SAVING = PRICING.monthly.amount * 12 - PRICING.annual.amount;
const MONTHLY = PRICING_MATRIX.filter((row) => row.monthly);
const ANNUAL_EXTRA = PRICING_MATRIX.filter((row) => row.annual && !row.monthly);

const PLANS = [
  {
    ...PRICING.monthly,
    note: "Pay month to month.",
    intro: "Everything one shop needs at the counter:",
    features: MONTHLY,
  },
  {
    ...PRICING.annual,
    note: `Saves ₹${SAVING.toLocaleString("en-IN")} a year for each shop.`,
    intro: "Everything in Monthly, and:",
    features: ANNUAL_EXTRA,
  },
];

/** Both plans, built from lib/seo/pricing.ts. Used on `/` and `/pricing`. */
export default function PlanCards() {
  return (
    <div className="mx-auto grid max-w-3xl gap-3.5 md:grid-cols-2">
      {PLANS.map((plan) => {
        const annual = plan.label === "Annual";
        return (
          <article
            key={plan.label}
            data-glow
            data-accent={annual ? "teal" : "blue"}
            className={`lp-card flex h-full flex-col p-5 ${annual ? "lp-ring" : ""}`}
          >
            <h3 className="text-sm font-semibold text-[var(--ink)]">{plan.label}</h3>
            <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
              <span className="text-[2rem] font-bold leading-tight tracking-[-0.03em] text-slate-900">{plan.display}</span>
              <span className="text-sm text-slate-600">{plan.unit}</span>
            </p>
            <p className={`mt-1 text-sm font-medium ${annual ? "text-emerald-700" : "text-slate-600"}`}>{plan.note}</p>
            <p className="mt-4 border-t border-[#d5e2f5] pt-3.5 text-sm font-semibold text-slate-900">{plan.intro}</p>
            <ul className="mb-5 mt-2.5 space-y-2">
              {plan.features.map((row) => (
                <li key={row.feature} className="flex items-start gap-2 text-sm leading-snug text-slate-700">
                  <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                  {row.feature}
                </li>
              ))}
            </ul>
            <TrialButton className={`${annual ? BTN_PRIMARY : BTN_SECONDARY} mt-auto w-full`}>
              Try {PRICING.trialDays} days first
            </TrialButton>
          </article>
        );
      })}
    </div>
  );
}
