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
    <div className="mx-auto grid max-w-4xl gap-4 md:grid-cols-2">
      {PLANS.map((plan) => {
        const annual = plan.label === "Annual";
        return (
          <article
            key={plan.label}
            className={`flex h-full flex-col rounded-3xl border bg-white p-6 sm:p-8 ${
              annual
                ? "border-2 border-[#2563eb] shadow-[0_32px_64px_-40px_rgba(37,99,235,0.6)]"
                : "border-[#dfe7f2]"
            }`}
          >
            <h3 className="text-lg font-semibold text-slate-900">{plan.label}</h3>
            <p className="mt-3 flex flex-wrap items-baseline gap-x-2">
              <span className="text-5xl font-bold tracking-[-0.04em] text-slate-900">{plan.display}</span>
              <span className="text-[15px] text-slate-500">{plan.unit}</span>
            </p>
            <p className={`mt-2 text-[15px] font-medium ${annual ? "text-emerald-700" : "text-slate-600"}`}>{plan.note}</p>
            <p className="mt-6 border-t border-[#e6edf7] pt-5 text-[15px] font-semibold text-slate-900">{plan.intro}</p>
            <ul className="mb-8 mt-3 space-y-2.5">
              {plan.features.map((row) => (
                <li key={row.feature} className="flex items-start gap-2.5 text-[15px] leading-snug text-slate-700">
                  <Check className="mt-0.5 size-4 shrink-0 text-[#2563eb]" aria-hidden="true" />
                  {row.feature}
                </li>
              ))}
            </ul>
            <TrialButton className={`${annual ? BTN_PRIMARY : BTN_SECONDARY} mt-auto w-full`}>
              Request {PRICING.trialDays}-day trial
            </TrialButton>
          </article>
        );
      })}
    </div>
  );
}
