import type { ComponentType } from "react";
import { Reveal, Stage } from "./Reveal";
import { CARD, CONTAINER, SectionHeading } from "./ui";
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

const FEATURES: { title: string; body: string; preview: ComponentType; span: string }[] = [
  {
    title: "Sales and GST invoices",
    body: "Bill frames, lenses and services on one screen. Each line keeps its own HSN code and tax rate, and the bill goes out by print, PDF or WhatsApp.",
    preview: SalesPreview,
    span: "lg:col-span-7",
  },
  {
    title: "Purchase management",
    body: "Take a photo of the supplier's bill. The items, rates and GST are read for you to check, then added to stock.",
    preview: PurchasePreview,
    span: "lg:col-span-5",
  },
  {
    title: "Inventory and barcodes",
    body: "Know what is on the shelf in every category, get told when it runs low, and print frame tags.",
    preview: InventoryPreview,
    span: "lg:col-span-4",
  },
  {
    title: "Customers and prescriptions",
    body: "Every eye test stays with the customer, so the next pair starts from the last prescription.",
    preview: PrescriptionPreview,
    span: "lg:col-span-4",
  },
  {
    title: "Order tracking",
    body: "Follow each pair from the lab to the customer, and message them when it is ready.",
    preview: OrdersPreview,
    span: "lg:col-span-4",
  },
  {
    title: "Payments, dues and returns",
    body: "Take an advance now and the balance at delivery. Refund in cash or as store credit.",
    preview: PaymentsPreview,
    span: "lg:col-span-4",
  },
  {
    title: "Reports and analytics",
    body: "Daily sales, GST summaries and salesperson results, without a spreadsheet.",
    preview: ReportsPreview,
    span: "lg:col-span-4",
  },
  {
    title: "Appointments",
    body: "Let customers book an eye test online, and see the day's visits at the counter.",
    preview: AppointmentsPreview,
    span: "lg:col-span-4",
  },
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
    <section id="features" aria-labelledby="features-heading" className="scroll-mt-20 bg-[#f5f8fd] py-16 sm:py-24">
      <div className={CONTAINER}>
        <SectionHeading id="features-heading" title="Everything the shop does in a day," accent="kept in one system.">
          Optical store software that covers the counter, the stockroom and the
          accounts, so nothing has to be written down twice.
        </SectionHeading>

        <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:mt-14 lg:grid-cols-12">
          {FEATURES.map(({ title, body, preview: Preview, span }, i) => (
            <Reveal key={title} delay={(i % 3) * 80} className={span}>
              <article
                className={`${CARD} group flex h-full flex-col p-5 transition-[border-color,box-shadow] duration-300 hover:border-[#a9c3f0] hover:shadow-[0_24px_48px_-28px_rgba(30,64,175,0.45)] sm:p-6`}
              >
                <h3 className="text-lg font-semibold tracking-[-0.015em] text-slate-900">{title}</h3>
                <p className="mt-1.5 max-w-lg text-[15px] leading-relaxed text-slate-600">{body}</p>
                <div className="flex flex-1 flex-col pt-5">
                  <Stage className="flex flex-1 flex-col justify-center rounded-2xl bg-[#f0f5fd] p-3 transition-colors duration-300 group-hover:bg-[#e5eefd] sm:p-4">
                    <Preview />
                  </Stage>
                </div>
              </article>
            </Reveal>
          ))}
        </div>

        <Reveal className="mt-8">
          <ul className="flex flex-col gap-x-6 gap-y-2 sm:flex-row sm:flex-wrap sm:justify-center text-[15px] text-slate-600">
            {ALSO.map((item) => (
              <li key={item} className="flex items-center gap-2">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-[#2563eb]" />
                {item}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
