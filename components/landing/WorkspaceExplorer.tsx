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
import { motion } from "framer-motion";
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

  return (
    <div ref={ref} className="rounded-xl bg-[var(--soft)] p-2">
      <ul className="grid grid-cols-2 gap-1 min-[420px]:grid-cols-3">
        {modules.map(({ name, icon: Icon }, i) => (
          <li key={name}>
            <button
              type="button"
              aria-pressed={i === active}
              onClick={() => pick(i)}
              className={`relative flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold transition-colors duration-300 ${
                i === active ? "text-white" : "text-slate-700 hover:bg-white/70 hover:text-[var(--ink)]"
              }`}
            >
              {i === active && (
                <motion.span
                  layoutId={`${kind}-module`}
                  className="absolute inset-0 rounded-lg bg-[var(--ink)]"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              )}
              <Icon className="relative size-4 shrink-0" aria-hidden="true" />
              <span className="relative truncate">{name}</span>
            </button>
          </li>
        ))}
      </ul>

      {/* Every description is in the HTML; the inactive ones are only faded out. */}
      <div className="mt-2 grid min-h-[74px] rounded-lg bg-white p-3.5">
        {modules.map(({ name, icon: Icon, line }, i) => (
          <div
            key={name}
            aria-hidden={i !== active}
            className={`flex items-center gap-3 [grid-area:1/1] transition-[opacity,transform,filter] duration-500 ${
              i === active ? "opacity-100" : "pointer-events-none translate-y-2 opacity-0 blur-[3px]"
            }`}
          >
            <Icon className="size-6 shrink-0 text-[var(--accent)]" strokeWidth={1.7} aria-hidden="true" />
            <p className="text-sm leading-relaxed text-slate-700">{line}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
