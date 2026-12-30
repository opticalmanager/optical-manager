import type { ComponentType, CSSProperties } from "react";
import Image from "next/image";
import { Check, Eye, MessageCircle, PackageCheck, ReceiptText, Store, Truck, UserRound, Wallet } from "lucide-react";

const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/** Step 1: one owner account branching out into shops. */
function SetUpScene() {
  const shops = ["First shop", "Second shop", "Third shop"];
  return (
    <div className="mx-auto w-full max-w-md">
      <div className="lp-a-pop mx-auto flex w-fit items-center gap-2.5 rounded-2xl bg-[#0b1530] px-5 py-3 font-semibold text-white">
        <UserRound className="size-5 text-[#8db4ff]" aria-hidden="true" />
        Owner account
      </div>
      <svg viewBox="0 0 300 60" className="h-14 w-full" fill="none" aria-hidden="true">
        {["M150 0 C150 34 50 24 50 60", "M150 0 V60", "M150 0 C150 34 250 24 250 60"].map((path, i) => (
          <path key={path} d={path} pathLength={1} className="lp-a-draw" style={d(350 + i * 160)} stroke="#7ba6f2" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {shops.map((shop, i) => (
          <div key={shop} className="lp-a-rise rounded-2xl border border-[#cfdef5] bg-white p-3 text-center" style={d(900 + i * 160)}>
            <Store className="mx-auto size-6 text-[#2563eb]" aria-hidden="true" />
            <p className="mt-2 text-[13px] font-semibold text-slate-800">{shop}</p>
          </div>
        ))}
      </div>
      <ul className="mt-4 flex flex-wrap justify-center gap-2">
        {["Staff access", "GST rates", "Stock", "Customers"].map((item, i) => (
          <li key={item} className="lp-a-pop flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[13px] font-medium text-emerald-800" style={d(1500 + i * 170)}>
            <Check className="size-3.5" aria-hidden="true" />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Step 2: one visit, from eye test to pickup. */
function CounterScene() {
  const steps = [
    { icon: Eye, label: "Eye test saved" },
    { icon: ReceiptText, label: "Bill made" },
    { icon: Wallet, label: "Advance taken" },
    { icon: Truck, label: "Lab order placed" },
    { icon: PackageCheck, label: "Picked up, balance paid" },
  ];
  return (
    <ol className="relative mx-auto w-full max-w-xs space-y-3">
      <span aria-hidden="true" className="absolute bottom-6 left-[1.35rem] top-6 w-0.5 bg-[#cfdef5]" />
      <span aria-hidden="true" className="lp-a-grow-y absolute bottom-6 left-[1.35rem] top-6 w-0.5 bg-[#2563eb]" style={{ transformOrigin: "top", animationDuration: "2.4s", ...d(200) }} />
      {steps.map(({ icon: Icon, label }, i) => (
        <li key={label} className="lp-a-rise relative flex items-center gap-4" style={d(200 + i * 440)}>
          <span className="grid size-11 shrink-0 place-items-center rounded-full border-4 border-[#eaf2ff] bg-[#2563eb] text-white">
            <Icon className="size-[18px]" aria-hidden="true" />
          </span>
          <span className="flex-1 rounded-2xl border border-[#cfdef5] bg-white px-4 py-2.5 text-[15px] font-medium text-slate-800">{label}</span>
        </li>
      ))}
    </ol>
  );
}

/** Step 3: records stream into Eva and come out as a briefing. */
function EvaScene() {
  const sources = ["Sales", "Stock", "Prescriptions", "Orders", "Dues"];
  return (
    <div className="mx-auto grid w-full max-w-lg grid-cols-[auto_minmax(1.5rem,1fr)_auto] items-center">
      <ul className="space-y-2.5">
        {sources.map((source, i) => (
          <li key={source} className="lp-a-rise grid h-9 place-items-center rounded-full border border-[#cfdef5] bg-white px-3 text-[13px] font-medium text-slate-700 sm:px-4" style={d(i * 110)}>
            {source}
          </li>
        ))}
      </ul>
      <svg viewBox="0 0 100 220" preserveAspectRatio="none" className="h-[220px] w-full" fill="none" aria-hidden="true">
        {[18, 64, 110, 156, 202].map((y, i) => (
          <path key={y} d={`M0 ${y} C55 ${y} 45 110 100 110`} className="lp-a-flow" stroke="#5b8ff0" strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ animationDelay: `${i * -260}ms` }} />
        ))}
      </svg>
      <div className="relative">
        <span aria-hidden="true" className="lp-a-halo absolute inset-2 rounded-full bg-[#7fb0ff]/50" />
        <Image src="/images/eva/eva-mascot.png" alt="Eva" width={144} height={144} className="lp-a-float relative size-28 sm:size-36" />
      </div>
      <div className="lp-a-focus col-span-3 mt-4 rounded-2xl border border-[#cfdef5] bg-white p-4" style={d(900)}>
        <p className="font-semibold text-slate-900">Daily briefing</p>
        <ul className="mt-2 grid gap-1.5 text-[15px] text-slate-600 sm:grid-cols-2">
          {["Yesterday's sales", "Collected and still due", "Top shop", "Late orders and low stock"].map((line, i) => (
            <li key={line} className="lp-a-rise flex items-center gap-2" style={d(1300 + i * 180)}>
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[#2563eb]" />
              {line}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Step 4: the right few people picked out of everyone. */
const CHOSEN = [3, 9, 12, 20, 25, 31, 38];
function GrowScene() {
  return (
    <div className="mx-auto w-full max-w-md">
      <div className="grid grid-cols-10 gap-2" role="img" aria-label="A few customers picked out of the whole customer list">
        {Array.from({ length: 40 }, (_, i) => {
          const order = CHOSEN.indexOf(i);
          return (
            <span key={i} className="relative aspect-square rounded-full bg-[#cfdef5]">
              {order >= 0 && (
                <span className="lp-a-pop absolute inset-0 grid place-items-center rounded-full bg-[#2563eb] text-white ring-4 ring-[#2563eb]/15" style={d(400 + order * 150)}>
                  <Check className="size-1/2" strokeWidth={3} aria-hidden="true" />
                </span>
              )}
            </span>
          );
        })}
      </div>
      <div className="mt-5 space-y-2.5">
        <p className="lp-a-rise max-w-[88%] rounded-2xl rounded-tl-md bg-white px-4 py-3 text-[15px] leading-snug text-slate-800 shadow-[0_12px_28px_-22px_rgba(15,23,42,0.6)]" style={d(1600)}>
          <MessageCircle className="mr-2 inline size-4 -translate-y-px text-emerald-600" aria-hidden="true" />
          Your yearly eye test is due. Come in this week and see the new frames.
        </p>
        <p className="lp-a-rise ml-auto w-fit max-w-[80%] rounded-2xl rounded-tr-md bg-emerald-600 px-4 py-3 text-[15px] font-medium text-white" style={d(2500)}>
          Can I come on Saturday?
        </p>
      </div>
    </div>
  );
}

export const HOW_SCENES: Record<string, ComponentType> = {
  "set-up": SetUpScene,
  run: CounterScene,
  understand: EvaScene,
  grow: GrowScene,
};
