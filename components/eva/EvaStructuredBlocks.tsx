"use client";

import React, { useMemo, useState } from "react";
import { ArrowUpDown, Download, TrendingUp } from "lucide-react";
import type { EvaPendingActionStatus } from "@/db/schema";
import type { EvaStructuredBlockItem } from "@/components/eva/types";
import {
  ActionConfirmationCard,
  type ConfirmationCardData,
} from "@/components/eva/ActionConfirmationCard";
import {
  ActionReceiptCard,
  type ActionReceiptData,
} from "@/components/eva/ActionReceiptCard";

interface MetricItem {
  label: string;
  value: string | number;
  sublabel?: string;
}

interface TableRowRecord {
  [key: string]: string | number | boolean | null;
}

function formatColumnHeader(col: string): string {
  return col
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return "-";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "number") {
    return Number.isInteger(val)
      ? val.toLocaleString("en-IN")
      : val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return String(val);
}

function sanitizeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? "" : String(raw);
  // Prevent CSV formula injection in Excel
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function exportTableToCsv(
  title: string | undefined,
  columns: string[],
  rows: TableRowRecord[]
) {
  const headerLine = columns.map((c) => sanitizeCsvCell(formatColumnHeader(c))).join(",");
  const dataLines = rows.map((row) =>
    columns.map((c) => sanitizeCsvCell(row[c])).join(",")
  );
  const csvContent = [headerLine, ...dataLines].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = (title || "eva-report").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  a.href = url;
  a.download = `${safeName}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function EvaKpiGridBlock({
  title,
  metrics,
}: {
  title?: string;
  metrics: MetricItem[];
}) {
  if (metrics.length === 0) return null;

  return (
    <div className="rounded-xl border border-[#E4E9F0] bg-slate-50/60 p-3">
      {title && (
        <div className="flex items-center gap-1.5 mb-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <TrendingUp className="w-3.5 h-3.5 text-indigo-600" />
          <span>{title}</span>
        </div>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {metrics.map((m, idx) => (
          <div
            key={idx}
            className="rounded-lg border border-[#E4E9F0] bg-white p-3 shadow-2xs"
          >
            <p className="text-[11px] font-medium text-slate-500 truncate">
              {m.label}
            </p>
            <p className="mt-1 text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
              {m.value}
            </p>
            {m.sublabel && (
              <p className="mt-0.5 text-[10px] font-medium text-slate-400 truncate">
                {m.sublabel}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function EvaInteractiveTableBlock({
  title,
  columns,
  rows,
  totalCount,
  truncated,
}: {
  title?: string;
  columns: string[];
  rows: TableRowRecord[];
  totalCount?: number;
  truncated?: boolean;
}) {
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const sortedRows = useMemo(() => {
    if (!sortCol) return rows;
    return [...rows].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === "number" && typeof bv === "number") {
        return sortAsc ? av - bv : bv - av;
      }
      return sortAsc
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [rows, sortCol, sortAsc]);

  if (columns.length === 0 || rows.length === 0) return null;

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortAsc((prev) => !prev);
    } else {
      setSortCol(col);
      setSortAsc(true);
    }
  };

  return (
    <div className="rounded-xl border border-[#E4E9F0] bg-white overflow-hidden shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50/80 border-b border-[#E4E9F0]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-bold uppercase tracking-wide text-slate-700 truncate">
            {title || "Data Breakdown"}
          </span>
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700">
            {truncated && totalCount
              ? `Top ${rows.length} of ${totalCount}`
              : `${rows.length} row${rows.length === 1 ? "" : "s"}`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => exportTableToCsv(title, columns, sortedRows)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:text-indigo-700 transition-colors cursor-pointer"
        >
          <Download className="w-3 h-3" />
          <span>Export CSV</span>
        </button>
      </div>

      <div className="overflow-x-auto eva-scrollbar">
        <table className="min-w-full text-xs text-left">
          <thead className="bg-slate-50/50 border-b border-slate-200">
            <tr>
              {columns.map((col) => (
                <th key={col} className="px-3.5 py-2 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort(col)}
                    className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <span>{formatColumnHeader(col)}</span>
                    <ArrowUpDown
                      className={`w-3 h-3 ${
                        sortCol === col ? "text-indigo-600" : "text-slate-400"
                      }`}
                    />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedRows.map((row, idx) => (
              <tr key={idx} className="hover:bg-indigo-50/30 transition-colors">
                {columns.map((col) => (
                  <td
                    key={col}
                    className="px-3.5 py-2 text-slate-700 whitespace-nowrap font-medium"
                  >
                    {formatCellValue(row[col])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function EvaStructuredBlocks({
  blocks,
  actionStatusMap,
  onFollowUpPrompt,
  onActionStatusUpdated,
}: {
  blocks?: EvaStructuredBlockItem[] | null;
  actionStatusMap?: Record<string, EvaPendingActionStatus>;
  onFollowUpPrompt?: (prompt: string) => void;
  onActionStatusUpdated?: (actionId: string, nextStatus: EvaPendingActionStatus) => void;
}) {
  if (!blocks || blocks.length === 0) return null;

  return (
    <div className="mt-3 space-y-3">
      {blocks.map((block, idx) => {
        if (block.type === "confirmation_card") {
          const cardData = block.data as unknown as ConfirmationCardData;
          return (
            <ActionConfirmationCard
              key={cardData.actionId || idx}
              data={cardData}
              persistedStatus={actionStatusMap?.[cardData.actionId]}
              onFollowUpPrompt={onFollowUpPrompt}
              onStatusUpdated={onActionStatusUpdated}
            />
          );
        }

        if (block.type === "audit_receipt") {
          const receiptData = block.data as unknown as ActionReceiptData;
          return (
            <ActionReceiptCard
              key={receiptData.actionId || idx}
              data={receiptData}
              persistedStatus={actionStatusMap?.[receiptData.actionId]}
              onStatusUpdated={onActionStatusUpdated}
            />
          );
        }

        if (block.type === "kpi_grid") {
          const metrics = Array.isArray(block.data?.metrics)
            ? (block.data.metrics as MetricItem[])
            : [];
          return <EvaKpiGridBlock key={idx} title={block.title} metrics={metrics} />;
        }

        if (block.type === "table") {
          const columns = Array.isArray(block.data?.columns)
            ? (block.data.columns as string[])
            : [];
          const rows = Array.isArray(block.data?.rows)
            ? (block.data.rows as TableRowRecord[])
            : [];
          const totalCount =
            typeof block.data?.totalCount === "number"
              ? block.data.totalCount
              : undefined;
          const truncated = Boolean(block.data?.truncated);
          return (
            <EvaInteractiveTableBlock
              key={idx}
              title={block.title}
              columns={columns}
              rows={rows}
              totalCount={totalCount}
              truncated={truncated}
            />
          );
        }

        return null;
      })}
    </div>
  );
}
