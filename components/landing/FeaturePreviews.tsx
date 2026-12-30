import type { CSSProperties, ReactNode } from "react";
import { Barcode, CalendarCheck, Check, FileText, MessageCircle, Printer } from "lucide-react";

/**
 * Small animated sketches of the real screens.
 *
 * They use the product's own field names, statuses and HSN codes, and grey
 * bars wherever a shop's own figures would appear. No invented customers,
 * amounts or results (AGENTS.md rule 14).
 */
const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

function Bar({ w, delay = 0, tone = "bg-[#d9e3f1]", h = "h-2" }: { w: string; delay?: number; tone?: string; h?: string }) {
  return <span className={`lp-a-grow-x block rounded-full ${h} ${tone}`} style={{ width: w, ...d(delay) }} />;
}

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-[#e2eaf5] bg-white p-3.5 shadow-[0_8px_24px_-18px_rgba(30,64,175,0.45)] ${className}`}>
      {children}
    </div>
  );
}

export function SalesPreview() {
  const rows = [
    { item: "Frame", hsn: "HSN 9003", w: "70%" },
    { item: "Lenses", hsn: "HSN 9001", w: "88%" },
    { item: "Sunglasses", hsn: "HSN 9004", w: "56%" },
  ];
  const actions = [
    { icon: Printer, label: "Print" },
    { icon: FileText, label: "PDF" },
    { icon: MessageCircle, label: "WhatsApp" },
  ];
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto]">
      <Panel>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-900">Tax invoice</span>
          <span className="lp-a-pop rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700" style={d(1200)}>
            Paid
          </span>
        </div>
        <ul className="mt-3 divide-y divide-[#edf2f9]">
          {rows.map((row, i) => (
            <li key={row.item} className="lp-a-rise grid grid-cols-[4.75rem_4.25rem_minmax(0,1fr)] items-center gap-2 py-2 text-[13px]" style={d(150 + i * 160)}>
              <span className="font-medium text-slate-800">{row.item}</span>
              <span className="text-xs text-slate-500">{row.hsn}</span>
              <span className="flex justify-end"><Bar w={row.w} delay={300 + i * 160} /></span>
            </li>
          ))}
        </ul>
        <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-500">
          {["CGST", "SGST", "Total"].map((label, i) => (
            <div key={label} className="space-y-1.5 rounded-lg bg-[#f4f7fc] p-2">
              <span>{label}</span>
              <Bar w={i === 2 ? "90%" : "60%"} delay={800 + i * 120} tone={i === 2 ? "bg-[#2563eb]" : "bg-[#b9cdf0]"} />
            </div>
          ))}
        </div>
      </Panel>
      <div className="flex gap-2 lg:flex-col lg:justify-center">
        {actions.map(({ icon: Icon, label }, i) => (
          <span
            key={label}
            className="lp-a-rise flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#e2eaf5] bg-white px-2 py-2.5 text-[13px] font-medium text-slate-700 lg:flex-none lg:px-3 lg:justify-start"
            style={d(1300 + i * 140)}
          >
            <Icon className="size-4 text-[#2563eb]" aria-hidden="true" />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function PurchasePreview() {
  const fields = ["Supplier", "Items and quantity", "Rate and GST"];
  return (
    <div className="grid grid-cols-[0.8fr_1.2fr] items-center gap-3">
      <Panel className="relative h-[156px] overflow-hidden">
        <p className="text-xs font-semibold text-slate-500">Supplier bill</p>
        <div className="mt-3 space-y-2.5">
          {["80%", "55%", "92%", "68%", "85%"].map((w, i) => (
            <span key={i} className="block h-1.5 rounded-full bg-[#dfe7f2]" style={{ width: w }} />
          ))}
        </div>
        <span aria-hidden="true" className="lp-a-scan absolute inset-x-0 top-4 h-6 border-b-2 border-[#2563eb] bg-gradient-to-t from-[#2563eb]/20 to-transparent" />
      </Panel>
      <ul className="space-y-2">
        {fields.map((label, i) => (
          <li key={label} className="lp-a-rise flex items-center gap-2 rounded-xl border border-[#e2eaf5] bg-white px-3 py-2.5 text-[13px] font-medium text-slate-700" style={d(500 + i * 380)}>
            <Check className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function InventoryPreview() {
  const rows = [
    { name: "Frames", w: "82%" },
    { name: "Lenses", w: "64%" },
    { name: "Contact lenses", w: "18%", low: true },
  ];
  return (
    <Panel>
      <ul className="space-y-3">
        {rows.map((row, i) => (
          <li key={row.name} className="space-y-1.5">
            <div className="flex h-5 items-center justify-between text-[13px] font-medium text-slate-700">
              {row.name}
              {row.low && (
                <span className="lp-a-pop rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700" style={d(1100)}>
                  Low stock
                </span>
              )}
            </div>
            <span className="block h-1.5 rounded-full bg-[#edf2f9]">
              <Bar w={row.w} delay={150 + i * 180} h="h-1.5" tone={row.low ? "bg-amber-500" : "bg-[#2563eb]"} />
            </span>
          </li>
        ))}
      </ul>
      <div className="lp-a-rise mt-3.5 flex items-center justify-between border-t border-dashed border-[#d5e0ef] pt-3 text-xs text-slate-500" style={d(900)}>
        <span>Barcode label, 81 × 12 mm</span>
        <Barcode className="h-6 w-10 text-slate-800" aria-hidden="true" />
      </div>
    </Panel>
  );
}

export function PrescriptionPreview() {
  return (
    <Panel>
      <div className="grid grid-cols-[2.25rem_repeat(4,1fr)] gap-1.5 text-center text-xs font-medium text-slate-500">
        <span />
        {["SPH", "CYL", "AXIS", "ADD"].map((h) => <span key={h}>{h}</span>)}
        {["OD", "OS"].map((eye, r) => (
          <div key={eye} className="contents">
            <span className="self-center text-left font-semibold text-slate-800">{eye}</span>
            {[0, 1, 2, 3].map((c) => (
              <span key={c} className="grid h-8 place-items-center rounded-lg bg-[#f1f5fb] px-2">
                <Bar w="70%" delay={200 + (r * 4 + c) * 110} tone="bg-[#8fb0ee]" h="h-1.5" />
              </span>
            ))}
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-3 flex items-baseline justify-center gap-3 border-t border-dashed border-[#d5e0ef] pt-3 font-bold text-slate-900">
        {["E", "F", "P", "T", "O", "Z"].map((letter, i) => (
          <span key={letter} className="lp-a-focus" style={{ fontSize: `${26 - i * 3}px`, ...d(700 + i * 190) }}>
            {letter}
          </span>
        ))}
      </div>
    </Panel>
  );
}

export function OrdersPreview() {
  const stages = ["Processing", "Ready", "Delivered"];
  return (
    <Panel className="flex flex-col justify-between gap-6">
      <div className="px-4 pt-2">
        <div className="relative h-1 rounded-full bg-[#dbe6f7]">
          {stages.map((stage, i) => (
            <span key={stage} className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#9dbbf0] bg-white" style={{ left: `${i * 50}%` }} />
          ))}
          <span className="lp-a-travel absolute left-full top-1/2 -ml-2.5 -mt-2.5 size-5 rounded-full border-4 border-white bg-[#2563eb] shadow-md" />
        </div>
        <div className="mt-3 flex justify-between text-xs font-medium text-slate-600">
          {stages.map((stage, i) => (
            <span key={stage} className={i === 0 ? "-ml-4" : i === 2 ? "-mr-4" : ""}>{stage}</span>
          ))}
        </div>
      </div>
      <p className="lp-a-rise flex items-center gap-2 rounded-xl rounded-bl-sm bg-emerald-50 px-3 py-2.5 text-[13px] font-medium text-emerald-900" style={d(900)}>
        <MessageCircle className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
        Your glasses are ready for pickup
      </p>
    </Panel>
  );
}

export function PaymentsPreview() {
  return (
    <Panel className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {["Cash", "UPI", "Card"].map((mode, i) => (
          <span
            key={mode}
            className={`lp-a-rise rounded-lg border py-2 text-center text-[13px] font-semibold ${
              i === 1 ? "border-[#2563eb] bg-[#eef4ff] text-[#1d4ed8]" : "border-[#e2eaf5] text-slate-600"
            }`}
            style={d(100 + i * 120)}
          >
            {mode}
          </span>
        ))}
      </div>
      {[
        { label: "Advance received", w: "100%", tone: "bg-emerald-500" },
        { label: "Balance due", w: "42%", tone: "bg-amber-500" },
        { label: "Store credit", w: "28%", tone: "bg-[#2563eb]" },
      ].map((row, i) => (
        <div key={row.label} className="grid grid-cols-[8rem_1fr] items-center gap-3 text-[13px] text-slate-700">
          {row.label}
          <Bar w={row.w} delay={450 + i * 170} tone={row.tone} h="h-1.5" />
        </div>
      ))}
    </Panel>
  );
}

export function ReportsPreview() {
  return (
    <Panel>
      <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
        {["Sales", "GST", "Staff", "Daily"].map((tab, i) => (
          <span key={tab} className={`rounded-full px-2.5 py-1 ${i === 0 ? "bg-[#2563eb] text-white" : "bg-[#f1f5fb] text-slate-600"}`}>
            {tab}
          </span>
        ))}
      </div>
      <div aria-hidden="true" className="mt-4 flex h-[92px] items-end gap-2">
        {[38, 52, 45, 66, 58, 78, 94].map((h, i) => (
          <span key={i} className={`lp-a-grow-y flex-1 rounded-t-md ${i === 6 ? "bg-[#2563eb]" : "bg-[#c6d8f7]"}`} style={{ height: `${h}%`, ...d(150 + i * 90) }} />
        ))}
      </div>
    </Panel>
  );
}

export function AppointmentsPreview() {
  return (
    <Panel>
      <div className="grid grid-cols-6 gap-1.5 text-center text-xs font-medium text-slate-500">
        {["M", "T", "W", "T", "F", "S"].map((day, i) => <span key={i}>{day}</span>)}
        {Array.from({ length: 12 }, (_, i) => (
          <span
            key={i}
            className={`grid h-8 place-items-center rounded-lg ${
              i === 8 ? "lp-a-pop bg-[#2563eb] text-white" : [1, 3, 5, 6, 10].includes(i) ? "bg-[#cfdef8]" : "bg-[#f1f5fb]"
            }`}
            style={d(700)}
          >
            {i === 8 && <CalendarCheck className="size-4" aria-hidden="true" />}
          </span>
        ))}
      </div>
      <p className="lp-a-rise mt-3 border-t border-dashed border-[#d5e0ef] pt-3 text-[13px] font-medium text-slate-700" style={d(1100)}>
        Booked from your own booking link
      </p>
    </Panel>
  );
}
