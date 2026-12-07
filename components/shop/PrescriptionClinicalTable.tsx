import React from "react";
import type { Prescription } from "@/types";
import type { PrescriptionDisplaySection } from "@/lib/prescription-helpers";
import type { PrescriptionClinicalMeta } from "@/db/schema/prescriptions";

/**
 * Formats sphere/cylinder diopter values cleanly (+ sign for hyperopia/plus, 0.00 for plano).
 */
export function formatClinicalDiopter(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === "") return "-";
  const num = typeof val === "string" ? parseFloat(val) : val;
  if (Number.isNaN(num)) {
    return typeof val === "string" && val.trim() ? val : "-";
  }
  if (num === 0) return "0.00";
  return num > 0 ? `+${num.toFixed(2)}` : num.toFixed(2);
}

/**
 * Formats ADD power: returns "-" when unset or 0.00 (Single Vision has no near addition).
 */
export function formatClinicalAdd(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === "") return "-";
  const num = typeof val === "string" ? parseFloat(val) : val;
  if (Number.isNaN(num)) {
    return typeof val === "string" && val.trim() ? val : "-";
  }
  if (Math.abs(num) < 0.001) return "-";
  return num > 0 ? `+${num.toFixed(2)}` : num.toFixed(2);
}

/**
 * Formats axis cleanly without trailing ".0" (e.g. "180.0" -> "180°").
 */
export function formatClinicalAxis(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === "") return "-";
  const str = String(val).trim();
  if (!str) return "-";
  const num = Number(str.replace(/°/g, ""));
  if (!Number.isNaN(num)) {
    const clean = Number.isInteger(num) ? String(num) : String(num);
    return `${clean}°`;
  }
  return str.endsWith("°") ? str : `${str}°`;
}

function formatClinicalPd(mono: unknown, combined: unknown): string {
  const m = String(mono ?? "").trim();
  if (m) return `${m} mm`;
  const c = String(combined ?? "").trim();
  if (c) return `${c} mm`;
  return "-";
}

interface PrescriptionClinicalTableProps {
  sections: PrescriptionDisplaySection[];
  isDualDistinct?: boolean;
  compact?: boolean;
}

/**
 * Renders the clinical optical prescription table matching the 2-row (RE/LE) entry card layout
 * and dynamically reflecting the selected prescription type (Specs / CL / Dist / Near).
 */
export function PrescriptionClinicalTable({
  sections,
  isDualDistinct = false,
  compact = false,
}: PrescriptionClinicalTableProps) {
  if (!sections || sections.length === 0) {
    return null;
  }

  const headPad = compact ? "py-1 px-1" : "py-2 px-1.5";
  const eyeHeadPad = compact ? "py-1 px-1" : "py-2 px-2";
  const cellPad = compact ? "py-1 px-1" : "py-2 px-1.5";

  return (
    <div className={compact ? "space-y-1.5" : "space-y-3"}>
      {sections.map((section) => {
        const rx: Partial<Prescription> = section.rx;
        const rightAddFormatted = formatClinicalAdd(rx.rightAdd);
        const leftAddFormatted = formatClinicalAdd(rx.leftAdd);
        const hasRightAdd = rightAddFormatted !== "-";
        const hasLeftAdd = leftAddFormatted !== "-";

        return (
          <div key={section.key} className={compact ? "space-y-1" : "space-y-1.5"}>
            {isDualDistinct && (
              <div className="flex items-center gap-1.5">
                <span
                  className={`px-2 py-0.5 rounded text-[8px] font-extrabold uppercase border ${section.typeMeta.badgeClassName}`}
                >
                  {section.typeMeta.label} VISION
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table
                className={`w-full table-fixed text-center border-collapse border border-slate-300 leading-tight bg-white ${
                  compact ? "text-[8.5px]" : "text-[10px]"
                }`}
              >
                <colgroup>
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "12%" }} />
                  <col style={{ width: "12%" }} />
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "12%" }} />
                  <col style={{ width: "12%" }} />
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "12%" }} />
                </colgroup>
                <thead>
                  <tr
                    className={`bg-slate-100 border-b border-slate-300 text-slate-600 font-extrabold uppercase tracking-wider ${
                      compact ? "text-[7.5px]" : "text-[8.5px]"
                    }`}
                  >
                    <th className={`border-r border-slate-300 ${eyeHeadPad} text-center`}>EYE</th>
                    <th className={`border-r border-slate-300 ${headPad}`}>SPH</th>
                    <th className={`border-r border-slate-300 ${headPad}`}>CYL</th>
                    <th className={`border-r border-slate-300 ${headPad}`}>AXIS</th>
                    <th className={`border-r border-slate-300 ${headPad} text-[#2563eb]`}>ADD</th>
                    <th className={`border-r border-slate-300 ${headPad}`}>V/N</th>
                    <th className={`border-r border-slate-300 ${headPad}`}>P.D.</th>
                    <th className={headPad}>CADD</th>
                  </tr>
                </thead>
                <tbody className={`divide-y divide-slate-200 font-bold ${compact ? "text-[8.5px]" : "text-[10.5px]"}`}>
                  {/* RIGHT EYE (RE / OD) */}
                  <tr className="border-b border-slate-200">
                    <td className={`border-r border-slate-300 ${cellPad} bg-slate-50/40`}>
                      <div className={`inline-flex items-center justify-center gap-1 bg-blue-50/80 border border-blue-200/80 rounded ${compact ? "px-1.5 py-0.5" : "px-2 py-0.5"}`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-[#2563eb] shrink-0" />
                        <span className={`font-black text-[#2563eb] ${compact ? "text-[8.5px]" : "text-[10px]"}`}>RE</span>
                        <span className={`text-slate-500 font-bold ${compact ? "text-[7.5px]" : "text-[8.5px]"}`}>(OD)</span>
                      </div>
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-900 font-black`}>
                      {formatClinicalDiopter(rx.rightSphere)}
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-800 font-extrabold`}>
                      {formatClinicalDiopter(rx.rightCylinder)}
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-800 font-extrabold`}>
                      {formatClinicalAxis(rx.rightAxis)}
                    </td>
                    <td
                      className={`border-r border-slate-300 ${cellPad} font-black ${
                        hasRightAdd
                          ? "bg-blue-50/50 text-[#2563eb]"
                          : "text-slate-400 font-semibold"
                      }`}
                    >
                      {rightAddFormatted}
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-700 font-semibold`}>
                      {rx.rightNv || "-"}
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-800 font-semibold`}>
                      {formatClinicalPd(rx.pdRight, rx.pd)}
                    </td>
                    <td className={`${cellPad} text-slate-600 font-semibold`}>
                      {(rx as any).caddRight || "-"}
                    </td>
                  </tr>

                  {/* LEFT EYE (LE / OS) */}
                  <tr>
                    <td className={`border-r border-slate-300 ${cellPad} bg-slate-50/40`}>
                      <div className={`inline-flex items-center justify-center gap-1 bg-emerald-50/80 border border-emerald-200/80 rounded ${compact ? "px-1.5 py-0.5" : "px-2 py-0.5"}`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
                        <span className={`font-black text-emerald-700 ${compact ? "text-[8.5px]" : "text-[10px]"}`}>LE</span>
                        <span className={`text-slate-500 font-bold ${compact ? "text-[7.5px]" : "text-[8.5px]"}`}>(OS)</span>
                      </div>
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-900 font-black`}>
                      {formatClinicalDiopter(rx.leftSphere)}
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-800 font-extrabold`}>
                      {formatClinicalDiopter(rx.leftCylinder)}
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-800 font-extrabold`}>
                      {formatClinicalAxis(rx.leftAxis)}
                    </td>
                    <td
                      className={`border-r border-slate-300 ${cellPad} font-black ${
                        hasLeftAdd
                          ? "bg-blue-50/50 text-[#2563eb]"
                          : "text-slate-400 font-semibold"
                      }`}
                    >
                      {leftAddFormatted}
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-700 font-semibold`}>
                      {rx.leftNv || "-"}
                    </td>
                    <td className={`border-r border-slate-300 ${cellPad} text-slate-800 font-semibold`}>
                      {formatClinicalPd(rx.pdLeft, rx.pd)}
                    </td>
                    <td className={`${cellPad} text-slate-600 font-semibold`}>
                      {(rx as any).caddLeft || "-"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {(() => {
              const cl = (rx as any).clinicalMeta?.cl as PrescriptionClinicalMeta["cl"] | undefined;
              const hasClParams = Boolean(
                cl &&
                  (cl.rightBc || cl.leftBc || cl.rightDia || cl.leftDia || cl.rightKrdv || cl.leftKrdv || cl.rightKrdh || cl.leftKrdh)
              );
              if (!hasClParams || !cl) return null;
              return (
                <div className="overflow-x-auto">
                  <table className="w-full table-fixed text-center border-collapse border border-slate-300 text-[9.5px] leading-tight bg-white">
                    <colgroup>
                      <col style={{ width: "16%" }} />
                      <col style={{ width: "21%" }} />
                      <col style={{ width: "21%" }} />
                      <col style={{ width: "21%" }} />
                      <col style={{ width: "21%" }} />
                    </colgroup>
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-300 text-slate-600 font-extrabold uppercase text-[8px] tracking-wider">
                        <th className="border-r border-slate-300 py-1 px-1.5">CL PARAMS</th>
                        <th className="border-r border-slate-300 py-1 px-1.5">BC (mm)</th>
                        <th className="border-r border-slate-300 py-1 px-1.5">DIA (mm)</th>
                        <th className="border-r border-slate-300 py-1 px-1.5">KRDV</th>
                        <th className="py-1 px-1.5">KRDH</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-[10px] font-bold text-slate-800">
                      {(["RE", "LE"] as const).map((side) => {
                        const isRight = side === "RE";
                        return (
                          <tr key={side}>
                            <td className={`border-r border-slate-300 py-1 px-1 font-black ${isRight ? "text-[#2563eb]" : "text-emerald-700"}`}>
                              {isRight ? "RE (OD)" : "LE (OS)"}
                            </td>
                            <td className="border-r border-slate-300 py-1 px-1">{(isRight ? cl.rightBc : cl.leftBc) || "-"}</td>
                            <td className="border-r border-slate-300 py-1 px-1">{(isRight ? cl.rightDia : cl.leftDia) || "-"}</td>
                            <td className="border-r border-slate-300 py-1 px-1">{(isRight ? cl.rightKrdv : cl.leftKrdv) || "-"}</td>
                            <td className="py-1 px-1">{(isRight ? cl.rightKrdh : cl.leftKrdh) || "-"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        );
      })}
    </div>
  );
}
