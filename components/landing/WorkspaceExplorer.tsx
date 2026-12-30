"use client";

import {
  BarChart3,
  CalendarDays,
  LayoutDashboard,
  Megaphone,
  Package,
  ShoppingCart,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useAutoAdvance } from "./useAutoAdvance";

type Module = { name: string; icon: LucideIcon; line: string };

/** Names match the real sidebars of the two panels. */
const MODULES: Record<"owner" | "shop", Module[]> = {
  owner: [
    { name: "Dashboard", icon: LayoutDashboard, line: "Sales, collections and dues for every shop, on one page." },
    { name: "Shops", icon: Store, line: "Add a branch, assign its manager and choose what they can open." },
    { name: "Reports", icon: TrendingUp, line: "Compare shops and salespeople, and download the GST figures." },
    { name: "Analytics", icon: BarChart3, line: "See which categories and brands are selling, and where." },
    { name: "Promotion", icon: Megaphone, line: "Find customers who are due to come back, and message them." },
    { name: "Eva AI", icon: Sparkles, line: "Ask a question about any shop and get the answer from its records." },
  ],
  shop: [
    { name: "Dashboard", icon: LayoutDashboard, line: "Pending orders and today's appointments, first thing." },
    { name: "Sales", icon: ShoppingCart, line: "Make the bill, book the order, take the payment, handle returns." },
    { name: "Inventory", icon: Package, line: "Search stock, print barcode tags, send items to another shop." },
    { name: "Purchases", icon: Truck, line: "Enter supplier bills or scan them, and keep vendor records." },
    { name: "Customers", icon: Users, line: "Open a customer to see past prescriptions, bills and dues." },
    { name: "Appointments", icon: CalendarDays, line: "Book, confirm and complete eye tests." },
  ],
};

export default function WorkspaceExplorer({ kind }: { kind: "owner" | "shop" }) {
  const modules = MODULES[kind];
  const { ref, active, pick } = useAutoAdvance<HTMLDivElement>(modules.length, kind === "owner" ? 3000 : 3400);
  const dark = kind === "owner";

  return (
    <div
      ref={ref}
      className={`grid overflow-hidden rounded-2xl border sm:grid-cols-[10.5rem_1fr] ${
        dark ? "border-white/10 bg-white/[0.05]" : "border-[#dfe7f2] bg-[#f5f8fd]"
      }`}
    >
      <ul className={`grid grid-cols-2 gap-1 p-2 sm:grid-cols-1 sm:border-r ${dark ? "border-white/10" : "border-[#dfe7f2]"}`}>
        {modules.map(({ name, icon: Icon }, i) => (
          <li key={name}>
            <button
              type="button"
              aria-pressed={i === active}
              onClick={() => pick(i)}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors duration-300 ${
                i === active
                  ? "bg-[#2563eb] text-white"
                  : dark
                    ? "text-slate-300 hover:bg-white/10"
                    : "text-slate-600 hover:bg-white"
              }`}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {name}
            </button>
          </li>
        ))}
      </ul>

      {/* Every description is in the HTML; the inactive ones are only faded out. */}
      <div className="grid p-5 sm:p-6">
        {modules.map(({ name, icon: Icon, line }, i) => (
          <div
            key={name}
            aria-hidden={i !== active}
            className={`flex flex-col justify-center [grid-area:1/1] transition-[opacity,transform,filter] duration-500 ${
              i === active ? "opacity-100" : "pointer-events-none translate-y-2 opacity-0 blur-[4px]"
            }`}
          >
            <Icon className={`size-8 ${dark ? "text-[#8db4ff]" : "text-[#2563eb]"}`} strokeWidth={1.6} aria-hidden="true" />
            <p className={`mt-4 text-xl font-semibold tracking-[-0.02em] ${dark ? "text-white" : "text-slate-900"}`}>{name}</p>
            <p className={`mt-1.5 text-[15px] leading-relaxed ${dark ? "text-slate-300" : "text-slate-600"}`}>{line}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
