import type { ComponentType } from "react";
import {
  BarChart3,
  Boxes,
  CalendarDays,
  Eye,
  PackageCheck,
  ReceiptText,
  ScanLine,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Reveal, Stage } from "./Reveal";
import { CARD, Section, SectionHeading, type Accent } from "./ui";
import {
  AppointmentsPreview,
  InventoryPreview,
  OrdersPreview,
  PaymentsPreview,
  PrescriptionPreview,
  PurchasePreview,
  ReportsPreview,
  SalesPreview,
} from "./FeaturePreviews";

const FEATURES: { title: string; body: string; icon: LucideIcon; accent: Accent; preview: ComponentType }[] = [
  { title: "Sales and GST invoices", body: "HSN and tax rate on every line. Print it, or send it on WhatsApp.", icon: ReceiptText, accent: "blue", preview: SalesPreview },
  { title: "Purchase management", body: "Photograph the supplier bill. Check the entries, add them to stock.", icon: ScanLine, accent: "teal", preview: PurchasePreview },
  { title: "Inventory and barcodes", body: "Live stock by category, low-stock alerts and printed frame tags.", icon: Boxes, accent: "amber", preview: InventoryPreview },
  { title: "Customers and prescriptions", body: "Every eye test on file, ready for the next pair.", icon: Eye, accent: "rose", preview: PrescriptionPreview },
  { title: "Order tracking", body: "From lab to pickup, with a message when it is ready.", icon: PackageCheck, accent: "teal", preview: OrdersPreview },
  { title: "Payments, dues and returns", body: "Advance now, balance at delivery, refunds as cash or credit.", icon: Wallet, accent: "blue", preview: PaymentsPreview },
  { title: "Reports and analytics", body: "Daily sales, GST and staff results without a spreadsheet.", icon: BarChart3, accent: "blue", preview: ReportsPreview },
  { title: "Appointments", body: "Customers book eye tests online. You see the day at a glance.", icon: CalendarDays, accent: "rose", preview: AppointmentsPreview },
];

const ALSO = [
  "Bills without internet, syncs later",
  "Stock transfers between shops",
  "Supplier and vendor records",
  "CSV import for customers, stock and old invoices",
  "Permissions for each staff member",
];

export default function FeaturesSection() {
  return (
    <Section id="features" tone="sky">
      <SectionHeading id="features-heading" title="Run the whole shop" accent="from one screen.">
        Optical store software for the counter, the stockroom and the accounts.
        Enter it once, and it is right everywhere.
      </SectionHeading>

      <div className="lp-swipe mt-7 grid gap-3.5 sm:grid-cols-2 lg:mt-9 lg:grid-cols-4">
        {FEATURES.map(({ title, body, icon: Icon, accent, preview: Preview }, i) => (
          <Reveal key={title} delay={(i % 4) * 70}>
            <article data-glow data-accent={accent} className={`${CARD} flex h-full flex-col p-3.5`}>
              <Stage className="flex h-[176px] flex-col justify-center rounded-xl bg-[var(--soft)] p-2.5">
                <Preview />
              </Stage>
              <div className="mt-3 flex items-center gap-2.5">
                <span className="lp-tile"><Icon className="size-[18px]" aria-hidden="true" /></span>
                <h3 className="text-[15px] font-semibold leading-tight tracking-[-0.01em] text-slate-900">{title}</h3>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
            </article>
          </Reveal>
        ))}
      </div>

      {/* The second copy only keeps the loop seamless. */}
      <div className="lp-marquee mt-6">
        <div>
          {[false, true].map((copy) => (
            <ul key={String(copy)} aria-hidden={copy} className="flex shrink-0 gap-2.5 pr-2.5">
              {ALSO.map((item) => (
                <li key={item} className="whitespace-nowrap rounded-full border border-[#c9dbf5] bg-white/80 px-3.5 py-1.5 text-[13px] font-medium text-slate-700">
                  {item}
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </Section>
  );
}
