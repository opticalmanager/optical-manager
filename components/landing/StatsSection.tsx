import { IndianRupee, Clock, Barcode, WifiOff, Activity } from "lucide-react";
import {
  FadeIn,
  StaggerContainer,
  StaggerItem,
  AnimatedCounter,
  TiltCard,
} from "./motion";

/**
 * Verifiable product facts only.
 *
 * The previous version claimed "30% faster billing", "100% stock accuracy"
 * and "99.9% uptime" — none of which were measured or sourced. Every figure
 * below is checkable against shipped behaviour or published pricing.
 */
const stats = [
  {
    icon: IndianRupee,
    numValue: 499,
    prefix: "₹",
    suffix: "",
    label: "Per store, per month",
    caption: "₹4,999 per store per year on the annual plan",
    tone: "text-blue-600 bg-blue-50 border-blue-100",
  },
  {
    icon: Clock,
    numValue: 14,
    prefix: "",
    suffix: " days",
    label: "Free trial access",
    caption: "Activated by our team on WhatsApp",
    tone: "text-emerald-600 bg-emerald-50 border-emerald-100",
  },
  {
    icon: Barcode,
    numValue: 81,
    prefix: "",
    suffix: " × 12 mm",
    label: "D-Gum thermal label",
    caption: "Native TSPL2 & ZPL2 for TSC and Zebra printers",
    tone: "text-indigo-600 bg-indigo-50 border-indigo-100",
  },
  {
    icon: WifiOff,
    numValue: 0,
    prefix: "",
    suffix: "",
    label: "Internet needed to bill",
    caption: "Offline session mode syncs when you reconnect",
    tone: "text-cyan-600 bg-cyan-50 border-cyan-100",
  },
];

export default function StatsSection() {
  return (
    <section
      id="stats"
      className="relative scroll-mt-24 bg-transparent py-16 px-4 border-b border-slate-200/50 overflow-hidden sm:py-20"
    >
      <div className="max-w-6xl mx-auto">
        <FadeIn direction="up" className="text-center mb-12">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/60 mb-3 shadow-2xs">
            <Activity className="w-3.5 h-3.5 text-blue-600" />
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700">
              By the numbers
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-slate-900 tracking-tight">
            Built for Indian optical retail
          </h2>
          <p className="mt-2 text-sm text-slate-600 font-medium">
            The facts that matter before you switch — pricing, trial, hardware
            and offline billing.
          </p>
        </FadeIn>

        <StaggerContainer
          staggerDelay={0.12}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5"
        >
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <StaggerItem key={stat.label}>
                <TiltCard className="h-full bg-white rounded-2xl p-4 sm:p-5 text-center border border-slate-200/80 shadow-xs hover:shadow-lg hover:border-blue-200 transition-all duration-300 flex flex-col items-center justify-between">
                  <div className="space-y-3">
                    <div
                      className={`w-11 h-11 rounded-xl border flex items-center justify-center mx-auto shadow-2xs ${stat.tone}`}
                    >
                      <Icon className="size-5" />
                    </div>

                    <div>
                      <p className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                        <AnimatedCounter
                          value={stat.numValue}
                          prefix={stat.prefix}
                          suffix={stat.suffix}
                        />
                      </p>
                      <p className="text-[11px] font-bold text-slate-800 uppercase tracking-wide mt-1.5">
                        {stat.label}
                      </p>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 font-semibold mt-3 pt-3 border-t border-slate-100 w-full leading-snug">
                    {stat.caption}
                  </p>
                </TiltCard>
              </StaggerItem>
            );
          })}
        </StaggerContainer>
      </div>
    </section>
  );
}
