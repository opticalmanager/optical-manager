"use client";

import React, { useState } from "react";
import type { DocumentData } from "@/services/document.service";
import {
  getShopBusinessDetails,
  getCustomerTaxDetails,
  resolvePrescriptionDisplaySettings,
} from "@/lib/document-config";
import {
  convertNumberToWords,
  formatDateDMY,
  formatDateDMonthY,
  formatPrescriptionVal,
  formatDecimal,
  formatReceiptDate,
  formatReceiptTime,
  safeFormatDateLocale,
} from "@/lib/invoice-helpers";
import { formatCurrency, cn } from "@/lib/utils";
import { resolveOpticalCategory } from "@/lib/optical-category-resolver";
import {
  resolvePrescriptionDisplaySections,
  getRxTypeBadgeMeta,
} from "@/lib/prescription-helpers";
import { PrescriptionClinicalTable } from "@/components/shop/PrescriptionClinicalTable";
import {
  isNetTaxableSubtotalInvoice,
  resolveInvoiceLineDisplay,
} from "@/utils/shop-settings";
import { Printer } from "lucide-react";

interface InvoiceDocumentProps {
  data: DocumentData;
  mode: "INVOICE" | "RECEIPT" | "PRESCRIPTION";
  format?: "A4" | "A5";
}

export function InvoiceDocument({ data, mode, format = "A4" }: InvoiceDocumentProps) {
  const isA5 = format === "A5";
  const invoice = data?.invoice;
  const shop = data?.shop;
  const customer = data?.customer;
  const lineItems = data?.lineItems || [];
  const prescriptions = data?.prescriptions || [];
  const receipt = data?.receipt;
  const rxMatchOpts = {
    orderNumber: data?.order?.orderNumber || invoice?.invoiceNumber || null,
    invoiceId: invoice?.id || null,
  };

  if (!invoice) {
    return (
      <div className="flex items-center justify-center min-h-[50vh] text-slate-500 font-bold">
        Document data is not available.
      </div>
    );
  }

  const {
    showPrescriptionOnInvoice,
    showPrescriptionOnBooking,
    printRxShowEyewearDetails,
    printRxShowMedicalHistory,
    printRxShowDoctorSignature,
    printRxShowGstin,
    prescriptionAdvisoryNote,
  } = resolvePrescriptionDisplaySettings(data);
  const shopDetails = getShopBusinessDetails(shop);
  const customerTax = getCustomerTaxDetails(customer);

  const shopName = shopDetails.name;
  const shopAddress = shopDetails.address;
  const shopGstin = shopDetails.gstin;
  const shopCin = shopDetails.cin;
  const shopPhone = shopDetails.phone;

  // Custom metadata for compliance based on invoice layout
  const shopMsme = shopDetails.msmeUdyam;
  const patientState = customerTax.state;
  const patientPan = customerTax.pan;
  const patientGstin = customerTax.gstin;

  const customerName = customer?.fullName || "Walk-in Customer";
  const customerPhone = customer?.phone || "";
  const customerAddress = customer?.address || "";

  if (mode === "INVOICE") {
    // -------------------------------------------------------------
    // INVOICE MODE CALCULATIONS
    // -------------------------------------------------------------
    const rxDisplay = resolvePrescriptionDisplaySections(
      prescriptions,
      invoice?.createdAt || data?.order?.createdAt,
      rxMatchOpts
    );
    const metaRx = rxDisplay.metaRx;
    const hasPrescription = rxDisplay.hasPrescription;
    const rxCategory = hasPrescription ? rxDisplay.primaryTypeMeta.label : "";
    const rxDoctorName = metaRx?.doctorName || (metaRx as any)?.prescribedBy || "";
    const rxNumber = metaRx?.rxNumber || "";

    const isNetSubtotal = isNetTaxableSubtotalInvoice(invoice);

    const totals = lineItems.reduce(
      (acc, item) => {
        const qty = item.quantity;
        const resolved = resolveInvoiceLineDisplay(item, isNetSubtotal);

        return {
          qty: acc.qty + qty,
          subtotal: acc.subtotal + resolved.subtotal,
          discount: acc.discount + resolved.discount,
          taxable: acc.taxable + resolved.taxable,
          gst: acc.gst + resolved.gst,
          amount: acc.amount + resolved.amount,
        };
      },
      { qty: 0, subtotal: 0, discount: 0, taxable: 0, gst: 0, amount: 0 }
    );

    const databaseTotal = parseFloat(invoice.total) || 0;
    const calculatedGrandTotal = totals.taxable + totals.gst;
    const roundOff = databaseTotal - calculatedGrandTotal;

    // Group items by Optical Category + GST rate slabs for tax summary table
    const taxSummarySlabs: {
      [key: string]: {
        particularsName: string;
        gstPercent: number;
        taxableValue: number;
        cgst: number;
        sgst: number;
        igst: number;
        total: number;
        sortOrder: number;
      };
    } = {};

    lineItems.forEach((item) => {
      const cgstPercent = parseFloat(item.cgstPercent) || 0;
      const sgstPercent = parseFloat(item.sgstPercent) || 0;
      const igstPercent = parseFloat(item.igstPercent) || 0;
      const totalPercent = cgstPercent + sgstPercent + igstPercent;

      if (totalPercent === 0) return;

      const resolved = resolveInvoiceLineDisplay(item, isNetSubtotal);
      const taxable = resolved.taxable;

      const cgst = parseFloat(item.cgstAmount) || 0;
      const sgst = parseFloat(item.sgstAmount) || 0;
      const igst = parseFloat(item.igstAmount) || 0;
      const totalTax = resolved.gst;

      const categoryInfo = resolveOpticalCategory(item.category, item.description);
      const key = `${categoryInfo.name}__${totalPercent.toFixed(2)}`;

      if (taxSummarySlabs[key]) {
        taxSummarySlabs[key].taxableValue += taxable;
        taxSummarySlabs[key].cgst += cgst;
        taxSummarySlabs[key].sgst += sgst;
        taxSummarySlabs[key].igst += igst;
        taxSummarySlabs[key].total += totalTax;
      } else {
        taxSummarySlabs[key] = {
          particularsName: categoryInfo.name,
          gstPercent: totalPercent,
          taxableValue: taxable,
          cgst,
          sgst,
          igst,
          total: totalTax,
          sortOrder: categoryInfo.sortOrder,
        };
      }
    });

    const taxSummaryRows = Object.values(taxSummarySlabs).sort(
      (a, b) => a.sortOrder - b.sortOrder || a.particularsName.localeCompare(b.particularsName)
    );
    const invoiceRefId = `${customer?.registrationId || "AXIS-KOL"} | ${invoice.invoiceNumber}`;

    const balanceDueNum = parseFloat(invoice.balanceDue) || 0;
    const amountPaidNum = parseFloat(invoice.amountPaid) || 0;
    const isFullyPaid = balanceDueNum <= 0;
    const isPartiallyPaid = !isFullyPaid && amountPaidNum > 0;

    return (
      <>
        {/* Strict Print CSS Overrides for Invoice */}
        <style
          dangerouslySetInnerHTML={{
            __html: `
              @media print {
                /* Hide layout sidebar, topbar, buttons, and navigation controls completely */
                aside, 
                header, 
                nav, 
                button, 
                .w-64,
                div.w-64,
                .print\\:hidden,
                [data-sidebar],
                [data-topbar],
                [role="navigation"],
                [role="banner"],
                [data-sonner-toaster],
                [data-sonner-toast],
                .toaster,
                div[aria-live="polite"],
                div[aria-live="assertive"] {
                  display: none !important;
                  width: 0 !important;
                  height: 0 !important;
                  overflow: hidden !important;
                  opacity: 0 !important;
                  visibility: hidden !important;
                  pointer-events: none !important;
                }

                /* Reset all ancestor and shell layout containers to unconstrained flow */
                html,
                body {
                  width: ${isA5 ? "148mm" : "210mm"} !important;
                  min-width: ${isA5 ? "148mm" : "210mm"} !important;
                  height: auto !important;
                  min-height: auto !important;
                  max-height: none !important;
                  overflow: visible !important;
                  position: static !important;
                  background: white !important;
                  background-color: white !important;
                  padding: 0 !important;
                  margin: 0 auto !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }

                .flex.h-screen.overflow-hidden,
                .flex-col.h-screen,
                div[class*="h-screen"],
                div[class*="overflow-hidden"],
                div[class*="overflow-y-auto"],
                div[class*="overflow-x-auto"],
                main,
                #root,
                #__next {
                  display: block !important;
                  height: auto !important;
                  min-height: auto !important;
                  max-height: none !important;
                  width: 100% !important;
                  overflow: visible !important;
                  position: static !important;
                  background: white !important;
                  padding: 0 !important;
                  margin: 0 !important;
                  border: none !important;
                  box-shadow: none !important;
                }

                /* Set up strict ${isA5 ? "A5" : "A4"} page boundaries */
                @page {
                  size: ${isA5 ? "A5 portrait" : "A4 portrait"};
                  margin: 0;
                }

                #invoice-print-area {
                  display: block !important;
                  visibility: visible !important;
                  width: ${isA5 ? "148mm" : "210mm"} !important;
                  max-width: ${isA5 ? "148mm" : "210mm"} !important;
                  margin: 0 auto !important;
                  padding: 0 !important;
                  overflow: visible !important;
                  position: relative !important;
                  background: white !important;
                }

                .print-page {
                  width: ${isA5 ? "148mm" : "210mm"} !important;
                  max-width: ${isA5 ? "148mm" : "210mm"} !important;
                  height: ${isA5 ? "auto" : "297mm"} !important;
                  min-height: ${isA5 ? "210mm" : "297mm"} !important;
                  max-height: ${isA5 ? "none" : "297mm"} !important;
                  page-break-before: avoid !important;
                  page-break-after: ${isA5 ? "auto" : "avoid"} !important;
                  page-break-inside: ${isA5 ? "auto" : "avoid"} !important;
                  break-before: avoid !important;
                  break-after: ${isA5 ? "auto" : "avoid"} !important;
                  break-inside: ${isA5 ? "auto" : "avoid"} !important;
                  position: relative !important;
                  box-sizing: border-box !important;
                  background: white !important;
                  border: none !important;
                  box-shadow: none !important;
                  overflow: ${isA5 ? "visible" : "hidden"} !important;
                }

                table {
                  page-break-inside: ${isA5 ? "auto" : "avoid"};
                }

                ${isA5 ? `
                thead {
                  display: table-header-group;
                }
                .a5-keep-together {
                  page-break-inside: avoid !important;
                  break-inside: avoid !important;
                }
                ` : ""}

                tr {
                  page-break-inside: avoid;
                  page-break-after: auto;
                }

                * {
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
              }
            `,
          }}
        />

        {/* ========================================================================= */}
        {/* OFFICIAL ${isA5 ? "A5" : "A4"} DOCUMENT VIEW (Authentic Paper Layout)     */}
        {/* ========================================================================= */}
        <div className="w-full max-w-full overflow-x-auto flex justify-center py-2 print:overflow-visible print:p-0 print:w-auto">
          <div
            id="invoice-print-area"
            data-paper-format={isA5 ? "A5" : "A4"}
            className={cn(
              "flex flex-col gap-0 items-center shrink-0 print:w-auto print:max-w-none",
              isA5 ? "invoice-a5 w-[559px] max-w-[559px]" : "w-[794px] max-w-[794px]"
            )}
          >
            {isA5 ? (
              /* ================= DEDICATED FULL-PAGE A5 TAX INVOICE (148mm × 210mm, Multi-Page Safe) ================= */
              <div className="bg-white border border-slate-200 shadow-xl flex flex-col justify-between print:border-none print:shadow-none print-page shrink-0 w-[559px] min-h-[794px] max-w-[559px] p-[6mm] print:w-[148mm] print:min-h-[210mm] print:h-auto print:max-h-none print:p-[5.5mm] text-black">
                <div className="flex-1 flex flex-col">
                  {/* Header Block */}
                  <div className="flex justify-between items-start gap-3 border-b-2 border-black pb-2.5">
                    <div className="flex gap-2.5 min-w-0">
                      <div className="mt-0.5 shrink-0">
                        <svg width="38" height="29" viewBox="0 0 100 80" fill="none" xmlns="http://www.w3.org/2000/svg">
                          <path
                            d="M50 10C25 10 5 40 5 40C5 40 25 70 50 70C75 70 95 40 95 40C95 40 75 10 50 10Z"
                            stroke="#a17c24"
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <circle cx="50" cy="40" r="16" stroke="#a17c24" strokeWidth="8" />
                          <circle cx="50" cy="40" r="6" fill="#a17c24" />
                        </svg>
                      </div>
                      <div className="min-w-0">
                        <h1 className="text-[13px] font-black text-black leading-tight tracking-tight uppercase">
                          {shopName}
                        </h1>
                        <div className="grid grid-cols-[50px_6px_1fr] gap-y-0.5 text-[9px] text-black font-semibold mt-1 leading-snug">
                          {shopAddress && (
                            <>
                              <div>Address</div>
                              <div>:</div>
                              <div className="whitespace-pre-line">{shopAddress}</div>
                            </>
                          )}
                          {shopGstin && (
                            <>
                              <div>GSTIN</div>
                              <div>:</div>
                              <div className="font-bold">{shopGstin}</div>
                            </>
                          )}
                          {shopCin && (
                            <>
                              <div>CIN</div>
                              <div>:</div>
                              <div>{shopCin}</div>
                            </>
                          )}
                          {shopMsme && (
                            <>
                              <div>MSME</div>
                              <div>:</div>
                              <div>{shopMsme}</div>
                            </>
                          )}
                          {shopPhone && (
                            <>
                              <div>Phone</div>
                              <div>:</div>
                              <div className="font-bold">{shopPhone}</div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Title & Invoice Ref */}
                    <div className="text-right shrink-0">
                      {parseFloat(invoice.balanceDue) > 0 && invoice.status !== "PAID" ? (
                        <div>
                          <h2 className="text-[13.5px] font-black text-[#0a52c3] tracking-wide leading-tight uppercase">
                            OPTICAL ORDER FORM
                          </h2>
                          <p className="text-[9.5px] font-bold text-slate-800 mt-1 uppercase">
                            Ref # {invoice.invoiceNumber}
                          </p>
                          <div className="inline-block mt-1.5 px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[9px] font-extrabold uppercase border border-rose-300">
                            DUES: {formatCurrency(parseFloat(invoice.balanceDue))}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <h2 className="text-[20px] font-black text-black tracking-wide leading-none">
                            INVOICE
                          </h2>
                          <p className="text-[9.5px] font-bold text-black mt-1.5 uppercase">
                            Tax Invoice
                          </p>
                          <p className="text-[10px] font-black text-black mt-0.5 font-mono">
                            {invoice.invoiceNumber}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 2-Column Bill To & Invoice Details Grid (Wide & Readable for A5) */}
                  <div className="grid grid-cols-[1.2fr_0.95fr] border border-black mt-3 text-[9.5px] font-semibold">
                    <div className="border-r border-black p-2.5 flex flex-col gap-0.5">
                      <span className="text-[9px] text-black font-black uppercase tracking-wide border-b border-black/80 pb-0.5 mb-1 block">
                        Bill To / Ship To
                      </span>
                      <span className="text-[10.5px] text-black font-black uppercase leading-tight">
                        {customerName}
                      </span>
                      {customerAddress && (
                        <span className="text-[9px] text-slate-800 leading-snug line-clamp-2">
                          {customerAddress}
                        </span>
                      )}
                      {customerPhone && (
                        <span className="text-[9px] font-bold text-black mt-0.5">
                          Phone: {customerPhone}
                        </span>
                      )}
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 text-[8.5px] text-slate-800">
                        {patientState && <span>State: <strong className="text-black">{patientState}</strong></span>}
                        {patientPan && <span>PAN: <strong className="text-black">{patientPan}</strong></span>}
                        {patientGstin && <span>GSTIN: <strong className="text-black">{patientGstin}</strong></span>}
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50/50 flex flex-col justify-between gap-1">
                      <span className="text-[9px] text-black font-black uppercase tracking-wide border-b border-black/80 pb-0.5 mb-0.5 block">
                        Invoice Details
                      </span>
                      <div className="grid grid-cols-[76px_1fr] gap-y-1 text-[9px] leading-snug">
                        <div className="text-slate-700 font-bold">Invoice No:</div>
                        <div className="text-black font-black font-mono break-all">{invoice.invoiceNumber}</div>

                        <div className="text-slate-700 font-bold">Date:</div>
                        <div className="text-black font-bold">{formatDateDMonthY(invoice.createdAt)}</div>

                        {patientState && (
                          <>
                            <div className="text-slate-700 font-bold">Supply Place:</div>
                            <div className="text-black font-bold">{patientState}</div>
                          </>
                        )}

                        {invoice.soldBy && (
                          <>
                            <div className="text-slate-700 font-bold">Sold By:</div>
                            <div className="text-black font-bold">{invoice.soldBy}</div>
                          </>
                        )}

                        <div className="text-slate-700 font-bold">Status:</div>
                        <div
                          className={cn(
                            "font-black uppercase",
                            isFullyPaid
                              ? "text-emerald-800"
                              : isPartiallyPaid
                                ? "text-amber-700"
                                : "text-rose-700"
                          )}
                        >
                          {isFullyPaid ? "PAID" : isPartiallyPaid ? "PARTIAL DUE" : "UNPAID"}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Optional Optical Prescription Table */}
                  {showPrescriptionOnInvoice && hasPrescription && (
                    <div className="mt-2.5 border border-black text-black">
                      <div className="flex items-center justify-between bg-slate-100 border-b border-black px-2 py-1 text-[8.5px] font-black uppercase tracking-wide">
                        <div className="flex items-center gap-1.5">
                          <span>Optical Prescription (Rx)</span>
                          {rxCategory && (
                            <span className="text-[8px] font-bold px-1 bg-white border border-black/40 rounded">
                              {rxCategory}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[8px] font-bold text-slate-800">
                          {rxDoctorName && <span>Optom: <strong className="text-black">{rxDoctorName}</strong></span>}
                          {rxNumber && <span>Rx: <strong className="text-black">{rxNumber}</strong></span>}
                        </div>
                      </div>
                      <PrescriptionClinicalTable
                        sections={rxDisplay.sections}
                        isDualDistinct={rxDisplay.isDualDistinct}
                        compact
                      />
                      {(metaRx?.lensType || metaRx?.frameName || metaRx?.notes || metaRx?.specialInstructions) && (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[8px] font-semibold text-slate-800 px-2 py-0.5 bg-slate-50 border-t border-black/40">
                          {metaRx.lensType && <span>Lens: <strong className="text-black">{metaRx.lensType}</strong></span>}
                          {metaRx.frameName && <span>Frame: <strong className="text-black">{metaRx.frameName}</strong></span>}
                          {metaRx.notes && <span>Notes: <strong className="text-black">{metaRx.notes}</strong></span>}
                          {metaRx.specialInstructions && <span>Instructions: <strong className="text-black">{metaRx.specialInstructions}</strong></span>}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Full-Width 8-Column Items Ledger Table (All Data Preserved, Crisp & Readable) */}
                  <div className="mt-3">
                    <table className="w-full table-fixed text-[9px] text-black border-collapse border border-black font-semibold leading-snug">
                      <thead>
                        <tr className="border-b border-black bg-slate-100 font-black text-[8.5px] uppercase tracking-tight">
                          <th className="border-r border-black px-1 py-1.5 text-center w-[5%]">#</th>
                          <th className="border-r border-black px-1.5 py-1.5 text-left w-[30%]">Item / Description</th>
                          <th className="border-r border-black px-1 py-1.5 text-center w-[8%]">Qty</th>
                          <th className="border-r border-black px-1 py-1.5 text-right w-[11%]">Rate</th>
                          <th className="border-r border-black px-1 py-1.5 text-right w-[9%]">Disc.</th>
                          <th className="border-r border-black px-1 py-1.5 text-right w-[12%]">Taxable</th>
                          <th className="border-r border-black px-1 py-1.5 text-right w-[12%]">GST</th>
                          <th className="px-1.5 py-1.5 text-right w-[13%]">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lineItems.map((item, idx) => {
                          const cgstPercent = parseFloat(item.cgstPercent) || 0;
                          const sgstPercent = parseFloat(item.sgstPercent) || 0;
                          const igstPercent = parseFloat(item.igstPercent) || 0;
                          const totalGstPercent = igstPercent > 0 ? igstPercent : cgstPercent + sgstPercent;

                          const resolved = resolveInvoiceLineDisplay(item, isNetSubtotal);
                          const rowGst = resolved.gst;
                          const taxable = resolved.taxable;
                          const totalAmount = resolved.amount;

                          const cellPadY = lineItems.length >= 6 ? "py-1" : "py-2";

                          return (
                            <tr key={item.id} className="border-b border-black/80 align-top">
                              <td className={cn("border-r border-black px-1 text-center font-bold text-[9px]", cellPadY)}>
                                {idx + 1}
                              </td>
                              <td className={cn("border-r border-black px-1.5 break-words", cellPadY)}>
                                <div className="font-black text-black uppercase text-[9px] leading-tight">
                                  {item.description}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[8px] text-slate-700 leading-tight">
                                  {item.brand && <span className="font-bold uppercase text-slate-900">{item.brand}</span>}
                                  {item.sku && <span className="font-mono font-bold">{item.sku}</span>}
                                  {item.hsnCode && (
                                    <span>
                                      HSN: <strong className="font-mono text-black">{item.hsnCode}</strong>
                                    </span>
                                  )}
                                  <span className="text-slate-500">{formatDateDMY(invoice.createdAt)}</span>
                                </div>
                              </td>
                              <td className={cn("border-r border-black px-1 text-center font-bold whitespace-nowrap", cellPadY)}>
                                {item.quantity} <span className="text-[7.5px] font-semibold text-slate-600">pcs</span>
                              </td>
                              <td className={cn("border-r border-black px-1 text-right font-medium", cellPadY)}>
                                {formatDecimal(item.unitPrice)}
                              </td>
                              <td className={cn("border-r border-black px-1 text-right font-medium", cellPadY)}>
                                {formatDecimal(item.discountAmount)}
                              </td>
                              <td className={cn("border-r border-black px-1 text-right font-bold", cellPadY)}>
                                {formatDecimal(taxable)}
                              </td>
                              <td className={cn("border-r border-black px-1 text-right leading-tight", cellPadY)}>
                                <div className="font-bold">{formatDecimal(rowGst)}</div>
                                <div className="text-[7.5px] text-slate-600 font-semibold">
                                  {totalGstPercent > 0 ? `${totalGstPercent.toFixed(1)}%` : "0%"}
                                  {igstPercent > 0
                                    ? " I"
                                    : cgstPercent > 0 || sgstPercent > 0
                                      ? ` (${cgstPercent.toFixed(0)}+${sgstPercent.toFixed(0)})`
                                      : ""}
                                </div>
                              </td>
                              <td className={cn("px-1.5 text-right font-black text-[9.5px]", cellPadY)}>
                                {formatDecimal(totalAmount)}
                              </td>
                            </tr>
                          );
                        })}

                        {/* Subtle ruled filler rows for short invoices so printed A5 sheet looks full & balanced */}
                        {!showPrescriptionOnInvoice && lineItems.length > 0 && lineItems.length <= 2 &&
                          Array.from({ length: 3 - lineItems.length }).map((_, fillerIdx) => (
                            <tr key={`filler-${fillerIdx}`} className="border-b border-black/15 h-9">
                              <td className="border-r border-black" />
                              <td className="border-r border-black" />
                              <td className="border-r border-black" />
                              <td className="border-r border-black" />
                              <td className="border-r border-black" />
                              <td className="border-r border-black" />
                              <td className="border-r border-black" />
                              <td />
                            </tr>
                          ))}

                        {/* Line Total Row */}
                        <tr className="border-t border-black font-black bg-slate-100 text-[9px]">
                          <td className="border-r border-black px-1 py-1.5" />
                          <td className="border-r border-black px-1.5 py-1.5 uppercase">
                            Total ({lineItems.length} {lineItems.length === 1 ? "Item" : "Items"})
                          </td>
                          <td className="border-r border-black px-1 py-1.5 text-center">
                            {totals.qty}
                          </td>
                          <td className="border-r border-black px-1 py-1.5 text-right text-[8px] text-slate-600">
                            {formatDecimal(totals.subtotal)}
                          </td>
                          <td className="border-r border-black px-1 py-1.5 text-right">
                            {formatDecimal(totals.discount)}
                          </td>
                          <td className="border-r border-black px-1 py-1.5 text-right">
                            {formatDecimal(totals.taxable)}
                          </td>
                          <td className="border-r border-black px-1 py-1.5 text-right">
                            {formatDecimal(totals.gst)}
                          </td>
                          <td className="px-1.5 py-1.5 text-right text-[9.5px]">
                            {formatDecimal(totals.amount)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Amount in Words + Totals Settlement Summary */}
                  <div className="grid grid-cols-[1.15fr_1fr] border border-black mt-3 a5-keep-together">
                    <div className="border-r border-black p-2.5 flex flex-col justify-between gap-2 bg-slate-50/30">
                      <div className="text-[9px] leading-snug">
                        <span className="font-black uppercase text-[8.5px] text-slate-700 block mb-0.5">
                          Amount in Words:
                        </span>
                        <span className="font-black italic text-black text-[9.5px]">
                          {convertNumberToWords(databaseTotal)}
                        </span>
                      </div>

                      <div className="border-t border-black/25 pt-1.5 grid grid-cols-2 gap-2 text-[9px]">
                        <div>
                          <span className="text-[8px] font-bold uppercase text-slate-600 block">
                            Amount Paid
                          </span>
                          <span className="text-[10.5px] font-black text-emerald-800">
                            {formatCurrency(amountPaidNum)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[8px] font-bold uppercase text-slate-600 block">
                            Balance Due
                          </span>
                          <span
                            className={cn(
                              "text-[10.5px] font-black",
                              balanceDueNum > 0 ? "text-rose-700" : "text-emerald-800"
                            )}
                          >
                            {formatCurrency(balanceDueNum)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="p-2.5 flex flex-col justify-center gap-1 text-[9.5px] font-bold">
                      <div className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 text-black">
                        <span className="text-slate-700">{isNetSubtotal ? "Taxable Value" : "Sub Total"}</span>
                        <span className="text-right font-bold">{formatDecimal(isNetSubtotal ? totals.taxable : totals.subtotal)}</span>

                        <span className="text-slate-700">{isNetSubtotal ? "Discount (Incl.)" : "Discount"}</span>
                        <span className="text-right font-bold">-{formatDecimal(totals.discount)}</span>

                        <span className="text-slate-700">{isNetSubtotal ? "GST (Included)" : "Total GST"}</span>
                        <span className="text-right font-bold">{formatDecimal(totals.gst)}</span>

                        <span className="text-slate-700">Round Off</span>
                        <span className="text-right font-bold">{formatDecimal(roundOff)}</span>
                      </div>

                      <div className="border-t-2 border-black mt-1 pt-1.5 flex items-baseline justify-between">
                        <span className="text-[11px] font-black uppercase text-black">Grand Total</span>
                        <span className="text-[13px] font-black text-black">
                          ₹{formatDecimal(databaseTotal)}
                        </span>
                      </div>

                      {parseFloat(invoice.creditApplied || "0") > 0 && (
                        <div className="border-t border-black/30 pt-1 flex flex-col gap-0.5 text-[9px]">
                          <div className="flex justify-between text-emerald-800 font-bold">
                            <span>Store Credit Applied</span>
                            <span>-{formatDecimal(parseFloat(invoice.creditApplied))}</span>
                          </div>
                          <div className="flex justify-between text-black font-black text-[10px]">
                            <span>Net Payable</span>
                            <span>₹{formatDecimal(Math.max(0, databaseTotal - parseFloat(invoice.creditApplied)))}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Full-Width Statutory GST Breakdown Table */}
                  <div className="border border-black mt-3 a5-keep-together">
                    <div className="bg-slate-100 border-b border-black px-2 py-1 text-[8.5px] font-black uppercase tracking-wide">
                      Statutory GST Breakdown
                    </div>
                    <table className="w-full text-[8.5px] text-black border-collapse">
                      <thead>
                        <tr className="border-b border-black font-bold bg-slate-50">
                          <th className="border-r border-black px-1.5 py-1 text-left">Category</th>
                          <th className="border-r border-black px-1 py-1 text-center">GST %</th>
                          <th className="border-r border-black px-1.5 py-1 text-right">Taxable</th>
                          <th className="border-r border-black px-1.5 py-1 text-right">CGST</th>
                          <th className="border-r border-black px-1.5 py-1 text-right">SGST</th>
                          <th className="border-r border-black px-1.5 py-1 text-right">IGST</th>
                          <th className="px-1.5 py-1 text-right">Total Tax</th>
                        </tr>
                      </thead>
                      <tbody>
                        {taxSummaryRows.map((row, idx) => (
                          <tr key={idx} className="border-b border-black/40">
                            <td className="border-r border-black px-1.5 py-1 text-left font-semibold">{row.particularsName}</td>
                            <td className="border-r border-black px-1 py-1 text-center">{row.gstPercent.toFixed(1)}%</td>
                            <td className="border-r border-black px-1.5 py-1 text-right">{formatDecimal(row.taxableValue)}</td>
                            <td className="border-r border-black px-1.5 py-1 text-right">{formatDecimal(row.cgst)}</td>
                            <td className="border-r border-black px-1.5 py-1 text-right">{formatDecimal(row.sgst)}</td>
                            <td className="border-r border-black px-1.5 py-1 text-right">{formatDecimal(row.igst)}</td>
                            <td className="px-1.5 py-1 text-right font-bold">{formatDecimal(row.total)}</td>
                          </tr>
                        ))}
                        <tr className="font-black bg-slate-100 border-t border-black">
                          <td className="border-r border-black px-1.5 py-1 text-left uppercase">Total</td>
                          <td className="border-r border-black px-1 py-1" />
                          <td className="border-r border-black px-1.5 py-1 text-right">{formatDecimal(totals.taxable)}</td>
                          <td className="border-r border-black px-1.5 py-1 text-right">
                            {formatDecimal(lineItems.reduce((s, i) => s + (parseFloat(i.cgstAmount) || 0), 0))}
                          </td>
                          <td className="border-r border-black px-1.5 py-1 text-right">
                            {formatDecimal(lineItems.reduce((s, i) => s + (parseFloat(i.sgstAmount) || 0), 0))}
                          </td>
                          <td className="border-r border-black px-1.5 py-1 text-right">
                            {formatDecimal(lineItems.reduce((s, i) => s + (parseFloat(i.igstAmount) || 0), 0))}
                          </td>
                          <td className="px-1.5 py-1 text-right">{formatDecimal(totals.gst)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Installment Payment History Log */}
                  {data.allReceipts && data.allReceipts.length > 0 && (
                    <div className="border border-black mt-3 text-[8.5px] a5-keep-together">
                      <div className="bg-slate-100 border-b border-black px-2 py-1 font-black text-black uppercase flex items-center justify-between text-[8px]">
                        <span>Payment History ({data.allReceipts.length})</span>
                        <span className="font-extrabold text-emerald-800">
                          {balanceDueNum <= 0 ? "FULLY SETTLED" : `DUE: ₹${balanceDueNum.toFixed(2)}`}
                        </span>
                      </div>
                      <table className="w-full text-center border-collapse text-[8.5px]">
                        <thead>
                          <tr className="border-b border-black font-bold bg-slate-50 text-slate-700 uppercase">
                            <th className="py-1 px-1.5 border-r border-black text-left">Receipt #</th>
                            <th className="py-1 px-1 border-r border-black">Date</th>
                            <th className="py-1 px-1 border-r border-black">Mode</th>
                            <th className="py-1 px-1.5 border-r border-black text-right">Paid</th>
                            <th className="py-1 px-1.5 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.allReceipts.map((r) => (
                            <tr key={r.id} className="border-b border-black/30 font-semibold text-slate-800">
                              <td className="py-1 px-1.5 border-r border-black text-left font-mono font-bold text-black">
                                {r.receiptNumber}
                              </td>
                              <td className="py-1 px-1 border-r border-black">
                                {safeFormatDateLocale(r.createdAt, "—", {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                })}
                              </td>
                              <td className="py-1 px-1 border-r border-black font-bold uppercase">
                                {r.paymentMethod}
                              </td>
                              <td className="py-1 px-1.5 border-r border-black text-right font-black text-emerald-800">
                                {formatCurrency(parseFloat(r.amountPaid))}
                              </td>
                              <td className="py-1 px-1.5 text-right font-bold">
                                {formatCurrency(parseFloat(r.balanceDue))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Bottom Anchored Bank Details (Optional) & Authorised Signatory */}
                  <div className="mt-auto pt-3 a5-keep-together">
                    {shopDetails.enableBankDetails && shopDetails.bankAccountNumber ? (
                      <div className="grid grid-cols-[1.2fr_0.9fr] gap-3 border border-black p-2 text-[8.5px]">
                        <div className="border-r border-black/40 pr-2.5">
                          <span className="font-black uppercase text-[8.5px] border-b border-black/50 pb-0.5 mb-1 block">
                            Bank Details
                          </span>
                          <div className="grid grid-cols-[62px_6px_1fr] gap-y-0.5 font-semibold leading-snug">
                            {shopDetails.bankName && (
                              <>
                                <span className="text-slate-700">Bank</span>
                                <span>:</span>
                                <span className="font-bold">{shopDetails.bankName}</span>
                              </>
                            )}
                            <span className="text-slate-700">A/c No.</span>
                            <span>:</span>
                            <span className="font-black font-mono">{shopDetails.bankAccountNumber}</span>
                            {shopDetails.bankIfsc && (
                              <>
                                <span className="text-slate-700">IFSC</span>
                                <span>:</span>
                                <span className="font-black font-mono">{shopDetails.bankIfsc}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col justify-between items-end text-right min-h-[48px]">
                          <span className="text-[8.5px] font-black uppercase text-black leading-tight">
                            For {shopName}
                          </span>
                          <div className="w-full pt-5 border-b border-black/50" />
                          <span className="text-[8px] font-bold text-slate-700 uppercase">
                            Authorised Signatory
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end">
                        <div className="w-[180px] flex flex-col justify-between items-end text-right min-h-[44px]">
                          <span className="text-[8.5px] font-black uppercase text-black leading-tight">
                            For {shopName}
                          </span>
                          <div className="w-full pt-5 border-b border-black/60" />
                          <span className="text-[8px] font-bold text-slate-700 uppercase">
                            Authorised Signatory
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* A5 Footer */}
                <div className="border-t-2 border-black pt-1.5 mt-2 flex justify-between items-center text-[8.5px] font-bold text-black a5-keep-together">
                  <div className="font-mono">{invoiceRefId}</div>
                  <div className="text-slate-700 font-semibold uppercase text-[7.5px]">
                    Computer-generated tax invoice
                  </div>
                  {lineItems.length <= 6 && <div>Page 1 of 1</div>}
                </div>
              </div>
            ) : (
            /* ================= SINGLE PAGE A4 TAX INVOICE ================= */
            <div
              className="bg-white border border-slate-200 shadow-xl flex flex-col justify-between print:border-none print:shadow-none print-page shrink-0 w-[794px] min-h-[1123px] max-w-[794px] p-[10mm] print:w-[210mm] print:h-[297mm] print:max-h-[297mm] print:p-[8mm]"
            >
            <div className="flex-1 flex flex-col">
              {/* Header Block */}
              <div className="flex justify-between items-start border-b border-black pb-2.5">
                <div className="flex gap-3">
                  {/* Golden Eye Logo */}
                  <div className="mt-1">
                    <svg width="42" height="32" viewBox="0 0 100 80" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path
                        d="M50 10C25 10 5 40 5 40C5 40 25 70 50 70C75 70 95 40 95 40C95 40 75 10 50 10Z"
                        stroke="#a17c24"
                        strokeWidth="8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <circle cx="50" cy="40" r="16" stroke="#a17c24" strokeWidth="8" />
                      <circle cx="50" cy="40" r="6" fill="#a17c24" />
                    </svg>
                  </div>

                  {/* Shop Metadata */}
                  <div>
                    <h1 className="text-sm font-black text-black leading-tight tracking-tight uppercase">
                      {shopName}
                    </h1>
                    <div className="grid grid-cols-[60px_8px_1fr] gap-y-0.5 text-[10px] text-black font-semibold mt-1">
                      {shopAddress && (
                        <>
                          <div>Address</div>
                          <div>:</div>
                          <div className="whitespace-pre-line leading-tight">{shopAddress}</div>
                        </>
                      )}

                      {shopGstin && (
                        <>
                          <div>GSTIN</div>
                          <div>:</div>
                          <div>{shopGstin}</div>
                        </>
                      )}

                      {shopCin && (
                        <>
                          <div>CIN</div>
                          <div>:</div>
                          <div>{shopCin}</div>
                        </>
                      )}

                      {shopMsme && (
                        <>
                          <div>MSME No.</div>
                          <div>:</div>
                          <div>{shopMsme}</div>
                        </>
                      )}

                      {shopPhone && (
                        <>
                          <div>Phone</div>
                          <div>:</div>
                          <div>{shopPhone}</div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Invoice Title */}
                <div className="text-right">
                  {parseFloat(invoice.balanceDue) > 0 && invoice.status !== "PAID" ? (
                    <div>
                      <h2 className="text-lg font-black text-[#0a52c3] tracking-wide leading-none uppercase">
                        OPTICAL ORDER FORM
                      </h2>
                      <p className="text-[10px] font-bold text-slate-700 mt-1 uppercase">
                        Order Ref # - {invoice.invoiceNumber}
                      </p>
                      <div className="inline-block mt-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-extrabold uppercase border border-rose-200">
                        OUTSTANDING DUES: {formatCurrency(parseFloat(invoice.balanceDue))}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h2 className="text-2xl font-black text-black tracking-wide leading-none">
                        INVOICE
                      </h2>
                      <p className="text-[11px] font-bold text-black mt-1.5 uppercase">
                        Invoice # - {invoice.invoiceNumber}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Bill / Ship Grid */}
              <div className="grid grid-cols-[1fr_1fr_1.1fr] border border-black mt-3 text-[10px] font-semibold">
                {/* Bill To */}
                <div className="border-r border-black p-2 flex flex-col gap-0.5">
                  <span className="text-black font-bold uppercase border-b border-black pb-0.5 mb-1 block">
                    Bill To,
                  </span>
                  <span className="text-black font-bold uppercase">{customerName}</span>
                  {customerAddress && <span className="text-slate-700 leading-normal line-clamp-3">{customerAddress}</span>}
                  {customerPhone && <span>Phone: {customerPhone}</span>}
                  <div className="mt-1 flex flex-col gap-0.5">
                    {patientState && <span>State : {patientState}</span>}
                    {patientPan && <span>PAN No: {patientPan}</span>}
                    {patientGstin && <span>GSTIN: {patientGstin}</span>}
                  </div>
                </div>

                {/* Ship To */}
                <div className="border-r border-black p-2 flex flex-col gap-0.5">
                  <span className="text-black font-bold uppercase border-b border-black pb-0.5 mb-1 block">
                    Ship To,
                  </span>
                  <span className="text-black font-bold uppercase">{customerName}</span>
                  {customerAddress && <span className="text-slate-700 leading-normal line-clamp-3">{customerAddress}</span>}
                  <div className="mt-1 flex flex-col gap-0.5">
                    {patientState && <span>State : {patientState}</span>}
                    {patientState && <span>Place of supply: {patientState}</span>}
                  </div>
                </div>

                {/* Invoice Details Card */}
                <div className="p-2 flex flex-col gap-1 bg-slate-50/10">
                  <div className="grid grid-cols-[100px_1fr] gap-y-1">
                    <div className="text-slate-600 font-bold">Invoice Number:</div>
                    <div className="text-black font-black">{invoice.invoiceNumber}</div>

                    <div className="text-slate-600 font-bold">Invoice Date:</div>
                    <div className="text-black font-bold">
                      {formatDateDMonthY(invoice.createdAt)}
                    </div>

                    {invoice.soldBy && (
                      <>
                        <div className="text-slate-600 font-bold">Sold By:</div>
                        <div className="text-black font-bold">{invoice.soldBy}</div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* OPTICAL PRESCRIPTION TABLE (Controlled by customization toggle, default OFF) */}
              {showPrescriptionOnInvoice && hasPrescription && (
                <div className="mt-2.5 border border-black text-black">
                  <div className="flex items-center justify-between bg-slate-100 border-b border-black px-2 py-0.5 text-[8px] font-black uppercase tracking-wider">
                    <div className="flex items-center gap-2">
                      <span>Optical Prescription (Rx Details)</span>
                      {rxCategory && (
                        <span className="text-[7.5px] font-bold px-1 py-0.2 bg-white border border-black/40 rounded">
                          {rxCategory}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-[7.5px] font-bold text-slate-700">
                      {rxDoctorName && (
                        <span>Doctor/Optom: <span className="text-black font-black">{rxDoctorName}</span></span>
                      )}
                      {rxNumber && (
                        <span>Rx No: <span className="text-black font-black">{rxNumber}</span></span>
                      )}
                    </div>
                  </div>

                  <PrescriptionClinicalTable
                    sections={rxDisplay.sections}
                    isDualDistinct={rxDisplay.isDualDistinct}
                    compact
                  />

                  {(metaRx?.lensType || metaRx?.frameName || metaRx?.notes || metaRx?.specialInstructions) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[7.5px] font-semibold text-slate-700 px-2 py-0.5 bg-slate-50 border-t border-black/40">
                      {metaRx.lensType && (
                        <span>Lens Type: <span className="font-black text-black">{metaRx.lensType}</span></span>
                      )}
                      {metaRx.frameName && (
                        <span>Frame: <span className="font-black text-black">{metaRx.frameName}</span></span>
                      )}
                      {metaRx.notes && (
                        <span>Notes: <span className="font-black text-black">{metaRx.notes}</span></span>
                      )}
                      {metaRx.specialInstructions && (
                        <span>Instructions: <span className="font-black text-black">{metaRx.specialInstructions}</span></span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Items Ledger Table */}
              <div className="mt-2.5">
                <table className="w-full table-fixed text-[9.5px] text-black border-collapse border border-black font-semibold leading-tight">
                  <thead>
                    <tr className="border-b border-black bg-slate-50 font-bold text-[8.5px] uppercase">
                      <th className="border-r border-black px-1 py-1 text-center w-[4%]">Sr.</th>
                      <th className="border-r border-black px-1.5 py-1 text-left w-[14%]">Order Details</th>
                      <th className="border-r border-black px-1.5 py-1 text-left w-[24%]">Product Description</th>
                      <th className="border-r border-black px-1 py-1 text-center w-[5%]">Qty</th>
                      <th className="border-r border-black px-1 py-1 text-right w-[8%]">Rate</th>
                      <th className="border-r border-black px-1 py-1 text-right w-[8%]">Sub Total</th>
                      <th className="border-r border-black px-1 py-1 text-right w-[7%]">Disc.</th>
                      <th className="border-r border-black px-1 py-1 text-right w-[8%]">Taxable</th>
                      <th className="border-r border-black px-0.5 py-1 text-center w-[7%]">GST %</th>
                      <th className="border-r border-black px-1 py-1 text-right w-[7%]">GST Amt</th>
                      <th className="px-1.5 py-1 text-right w-[8%]">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lineItems.map((item, idx) => {
                      const cgstPercent = parseFloat(item.cgstPercent) || 0;
                      const sgstPercent = parseFloat(item.sgstPercent) || 0;
                      const igstPercent = parseFloat(item.igstPercent) || 0;
                      const totalGstPercent = igstPercent > 0 ? igstPercent : (cgstPercent + sgstPercent);

                      const resolved = resolveInvoiceLineDisplay(item, isNetSubtotal);
                      const rowGst = resolved.gst;
                      const taxable = resolved.taxable;
                      const totalAmount = resolved.amount;

                      return (
                        <tr key={item.id} className="border-b border-black align-top hover:bg-slate-50/10">
                          {/* Sr No */}
                          <td className="border-r border-black px-1 py-1 text-center font-bold">
                            {idx + 1}
                          </td>

                          {/* Order Details */}
                          <td className="border-r border-black px-1.5 py-1 text-[8.5px] leading-tight break-words">
                            <div className="font-mono font-bold text-black">{item.sku || "—"}</div>
                            {item.brand && <div className="font-bold text-slate-800 uppercase">{item.brand}</div>}
                            <div className="text-[7.5px] text-slate-500">{formatDateDMY(invoice.createdAt)}</div>
                          </td>

                          {/* Product Description */}
                          <td className="border-r border-black px-1.5 py-1 text-[8.5px] leading-tight break-words">
                            <div className="font-bold text-black uppercase">{item.description}</div>
                            {item.hsnCode && (
                              <div className="text-[7px] leading-none font-bold text-slate-700 mt-0.5 inline-flex items-center gap-0.5 tracking-tight">
                                <span className="text-[6.5px] uppercase font-bold text-slate-500">HSN:</span>
                                <span className="font-mono font-bold text-black">{item.hsnCode}</span>
                              </div>
                            )}
                          </td>

                          {/* Qty */}
                          <td className="border-r border-black px-1 py-1 text-center text-[8.5px]">
                            {item.quantity} pcs
                          </td>

                          {/* Rate/Pcs */}
                          <td className="border-r border-black px-1 py-1 text-right text-[8.5px] font-medium">
                            {formatDecimal(item.unitPrice)}
                          </td>

                          {/* Sub Total */}
                          <td className="border-r border-black px-1 py-1 text-right text-[8.5px] font-medium">
                            {formatDecimal(item.subtotal)}
                          </td>

                          {/* Discount */}
                          <td className="border-r border-black px-1 py-1 text-right text-[8.5px] font-medium">
                            {formatDecimal(item.discountAmount)}
                          </td>

                          {/* Taxable value */}
                          <td className="border-r border-black px-1 py-1 text-right text-[8.5px] font-bold">
                            {formatDecimal(taxable)}
                          </td>

                          {/* GST % */}
                          <td className="border-r border-black px-0.5 py-1 text-center text-[8.5px] leading-tight">
                            <div className="font-bold">{totalGstPercent > 0 ? `${totalGstPercent.toFixed(1)}%` : "0%"}</div>
                            {igstPercent > 0 ? (
                              <div className="text-[7px] text-slate-500 font-semibold uppercase">IGST</div>
                            ) : cgstPercent > 0 || sgstPercent > 0 ? (
                              <div className="text-[7px] text-slate-500 font-semibold">
                                {cgstPercent > 0 ? `C:${cgstPercent.toFixed(0)}% ` : ""}{sgstPercent > 0 ? `S:${sgstPercent.toFixed(0)}%` : ""}
                              </div>
                            ) : null}
                          </td>

                          {/* GST Amount */}
                          <td className="border-r border-black px-1 py-1 text-right text-[8.5px] font-medium">
                            {formatDecimal(rowGst)}
                          </td>

                          {/* Amount */}
                          <td className="px-1.5 py-1 text-right text-[8.5px] font-black">
                            {formatDecimal(totalAmount)}
                          </td>
                        </tr>
                      );
                    })}

                    {/* Summary Totals Row */}
                    <tr className="border-b border-black font-black bg-slate-50 text-[8.5px]">
                      <td className="border-r border-black px-1 py-1 text-center"></td>
                      <td className="border-r border-black px-1.5 py-1 uppercase" colSpan={2}>
                        Line Total
                      </td>
                      <td className="border-r border-black px-1 py-1 text-center">
                        {totals.qty}
                      </td>
                      <td className="border-r border-black px-1 py-1"></td>
                      <td className="border-r border-black px-1 py-1 text-right">
                        {formatDecimal(totals.subtotal)}
                      </td>
                      <td className="border-r border-black px-1 py-1 text-right">
                        {formatDecimal(totals.discount)}
                      </td>
                      <td className="border-r border-black px-1 py-1 text-right">
                        {formatDecimal(totals.taxable)}
                      </td>
                      <td className="border-r border-black px-0.5 py-1 text-center"></td>
                      <td className="border-r border-black px-1 py-1 text-right">
                        {formatDecimal(totals.gst)}
                      </td>
                      <td className="px-1.5 py-1 text-right">
                        {formatDecimal(totals.amount)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Bottom Calculations & Tax Summary */}
              <div className="grid grid-cols-[1.3fr_1fr] gap-3 mt-2.5">
                {/* Left Column: Words, Tax Slab summary, bank details */}
                <div className="flex flex-col gap-2 font-semibold text-[9px]">
                  {/* Amount in words */}
                  <div className="leading-tight">
                    <span className="text-black font-bold">Amount in words: </span>
                    <span className="text-black font-black italic">
                      {convertNumberToWords(databaseTotal)}
                    </span>
                  </div>

                  {/* Tax summary table */}
                  <div className="border border-black">
                    <div className="bg-slate-50 border-b border-black px-1.5 py-0.5 text-[8.5px] font-bold uppercase">
                      Statutory GST Breakdown
                    </div>
                    <table className="w-full text-[8.5px] text-black border-collapse">
                      <thead>
                        <tr className="border-b border-black text-center font-bold bg-slate-50">
                          <th className="border-r border-black px-1.5 py-0.5 text-left">Particular Name</th>
                          <th className="border-r border-black px-1 py-0.5">GST %</th>
                          <th className="border-r border-black px-1.5 py-0.5 text-right">Taxable</th>
                          <th className="border-r border-black px-1.5 py-0.5 text-right">CGST</th>
                          <th className="border-r border-black px-1.5 py-0.5 text-right">SGST</th>
                          <th className="border-r border-black px-1.5 py-0.5 text-right">IGST</th>
                          <th className="px-1.5 py-0.5 text-right">Total Tax</th>
                        </tr>
                      </thead>
                      <tbody>
                        {taxSummaryRows.map((row, idx) => (
                          <tr key={idx} className="border-b border-black text-center">
                            <td className="border-r border-black px-1.5 py-0.5 text-left font-medium">{row.particularsName}</td>
                            <td className="border-r border-black px-1 py-0.5">{row.gstPercent.toFixed(1)}%</td>
                            <td className="border-r border-black px-1.5 py-0.5 text-right">{formatDecimal(row.taxableValue)}</td>
                            <td className="border-r border-black px-1.5 py-0.5 text-right">{formatDecimal(row.cgst)}</td>
                            <td className="border-r border-black px-1.5 py-0.5 text-right">{formatDecimal(row.sgst)}</td>
                            <td className="border-r border-black px-1.5 py-0.5 text-right">{formatDecimal(row.igst)}</td>
                            <td className="px-1.5 py-0.5 text-right font-bold">{formatDecimal(row.total)}</td>
                          </tr>
                        ))}
                        {/* Total row */}
                        <tr className="font-bold bg-slate-50 text-center">
                          <td className="border-r border-black px-1.5 py-0.5 text-left">Total</td>
                          <td className="border-r border-black px-1.5 py-0.5"></td>
                          <td className="border-r border-black px-1.5 py-0.5 text-right">{formatDecimal(totals.taxable)}</td>
                          <td className="border-r border-black px-1.5 py-0.5 text-right">
                            {formatDecimal(
                              lineItems.reduce((s, i) => s + (parseFloat(i.cgstAmount) || 0), 0)
                            )}
                          </td>
                          <td className="border-r border-black px-1.5 py-0.5 text-right">
                            {formatDecimal(
                              lineItems.reduce((s, i) => s + (parseFloat(i.sgstAmount) || 0), 0)
                            )}
                          </td>
                          <td className="border-r border-black px-1.5 py-0.5 text-right">
                            {formatDecimal(
                              lineItems.reduce((s, i) => s + (parseFloat(i.igstAmount) || 0), 0)
                            )}
                          </td>
                          <td className="px-1.5 py-0.5 text-right">{formatDecimal(totals.gst)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Bank Account Details */}
                  {shopDetails.enableBankDetails && shopDetails.bankAccountNumber ? (
                    <div className="border border-black p-1.5 flex flex-col gap-0.5 text-[8.5px]">
                      <span className="font-bold border-b border-black pb-0.5 mb-0.5 block uppercase">
                        Bank Details:
                      </span>
                      <div className="grid grid-cols-[65px_6px_1fr] gap-y-0.5">
                        {shopDetails.bankName && (
                          <>
                            <div>Bank Name</div>
                            <div>:</div>
                            <div>{shopDetails.bankName}</div>
                          </>
                        )}
                        <div>Account No.</div>
                        <div>:</div>
                        <div className="font-bold">{shopDetails.bankAccountNumber}</div>
                        {shopDetails.bankIfsc && (
                          <>
                            <div>IFS Code</div>
                            <div>:</div>
                            <div className="font-bold">{shopDetails.bankIfsc}</div>
                          </>
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Right Column: Ledger calculations & Settlement */}
                <div className="flex flex-col gap-1 text-[9.5px] font-bold pl-4">
                  <div className="grid grid-cols-[105px_8px_1fr] text-black">
                    <div>{isNetSubtotal ? "Taxable Value" : "Sub Total"}</div>
                    <div>:</div>
                    <div className="text-right">{formatDecimal(isNetSubtotal ? totals.taxable : totals.subtotal)}</div>

                    <div>{isNetSubtotal ? "Discount (Incl.)" : "Discount"}</div>
                    <div>:</div>
                    <div className="text-right">-{formatDecimal(totals.discount)}</div>

                    <div>{isNetSubtotal ? "GST (Included)" : "GST"}</div>
                    <div>:</div>
                    <div className="text-right">{formatDecimal(totals.gst)}</div>

                    <div>Round Off</div>
                    <div>:</div>
                    <div className="text-right">{formatDecimal(roundOff)}</div>

                    <div className="col-span-3 border-t border-black my-1" />

                    <div className="text-sm font-black text-black">Total Amount</div>
                    <div className="text-sm font-black text-black">:</div>
                    <div className="text-sm font-black text-black text-right">
                      {formatDecimal(databaseTotal)}
                    </div>

                    {parseFloat(invoice.creditApplied || "0") > 0 && (
                      <>
                        <div className="text-[8.5px] font-bold text-emerald-800">Store Credit Applied</div>
                        <div className="text-[8.5px] font-bold text-emerald-800">:</div>
                        <div className="text-[8.5px] font-bold text-emerald-800 text-right">
                          -{formatDecimal(parseFloat(invoice.creditApplied))}
                        </div>

                        <div className="text-xs font-black text-black border-t border-black/40 pt-0.5">Net Payable</div>
                        <div className="text-xs font-black text-black border-t border-black/40 pt-0.5">:</div>
                        <div className="text-xs font-black text-black text-right border-t border-black/40 pt-0.5">
                          {formatDecimal(Math.max(0, databaseTotal - parseFloat(invoice.creditApplied)))}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Payment status badge */}
                  <div className="mt-1 pt-1 border-t border-black/20 text-[8.5px]">
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-slate-600 font-semibold uppercase">Amount Paid:</span>
                      <span className="font-bold text-black">{formatCurrency(amountPaidNum)}</span>
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span className="text-slate-600 font-semibold uppercase">Balance Due:</span>
                      <span className={`font-black ${balanceDueNum > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                        {formatCurrency(balanceDueNum)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Installment Payment History Log */}
              {data.allReceipts && data.allReceipts.length > 0 && (
                <div className="border border-black mt-2 text-[8.5px]">
                  <div className="bg-slate-100 border-b border-black px-1.5 py-0.5 font-bold text-black uppercase flex items-center justify-between text-[8px]">
                    <span>Payment Settlement History ({data.allReceipts.length} Installments)</span>
                    <span className="font-extrabold text-emerald-800 uppercase">
                      {balanceDueNum <= 0 ? "Account Fully Settled" : `Pending Balance: ₹${balanceDueNum.toFixed(2)}`}
                    </span>
                  </div>
                  <table className="w-full text-center border-collapse text-[8px]">
                    <thead>
                      <tr className="border-b border-black font-bold bg-slate-50 text-slate-700 uppercase">
                        <th className="py-0.5 px-1 border-r border-black text-left">Receipt #</th>
                        <th className="py-0.5 px-1 border-r border-black">Payment Date</th>
                        <th className="py-0.5 px-1 border-r border-black">Payment Mode</th>
                        <th className="py-0.5 px-1 border-r border-black text-right">Amount Paid</th>
                        <th className="py-0.5 px-1 text-right">Remaining Dues</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.allReceipts.map((r) => (
                        <tr key={r.id} className="border-b border-black/30 font-semibold text-slate-800">
                          <td className="py-0.5 px-1 border-r border-black text-left font-mono font-bold text-black">
                            {r.receiptNumber}
                          </td>
                          <td className="py-0.5 px-1 border-r border-black">
                            {safeFormatDateLocale(r.createdAt, "—", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </td>
                          <td className="py-0.5 px-1 border-r border-black font-bold text-slate-700 uppercase">
                            {r.paymentMethod}
                          </td>
                          <td className="py-0.5 px-1 border-r border-black text-right font-black text-emerald-800">
                            {formatCurrency(parseFloat(r.amountPaid))}
                          </td>
                          <td className="py-0.5 px-1 text-right font-extrabold text-slate-700">
                            {formatCurrency(parseFloat(r.balanceDue))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

            </div>

            {/* Single-Page Footer */}
            <div className="border-t border-black pt-1 flex justify-between items-center text-[8.5px] font-bold text-black mt-2">
              <div>{invoiceRefId}</div>
              <div className="text-slate-600 font-semibold uppercase text-[7.5px]">
                This is a computer-generated tax invoice
              </div>
              <div>Page 1 of 1</div>
            </div>
          </div>
          )}
        </div>
      </div>
    </>
    );
  } else if (mode === "RECEIPT") {
    // -------------------------------------------------------------
    // RECEIPT MODE
    // -------------------------------------------------------------
    if (!receipt) {
      return (
        <div className="flex items-center justify-center min-h-[50vh] text-slate-500 font-bold">
          Receipt details are missing.
        </div>
      );
    }

    const formattedDate = formatReceiptDate(receipt.createdAt) || formatReceiptDate(invoice?.createdAt) || formatReceiptDate(new Date());
    const formattedTime = formatReceiptTime(receipt.createdAt) || formatReceiptTime(invoice?.createdAt) || formatReceiptTime(new Date());

    // Totals calculations
    const isNetSubtotalReceipt = isNetTaxableSubtotalInvoice(invoice);
    const subTotalSum = lineItems.reduce((acc, item) => acc + (parseFloat(item.subtotal) || 0), 0);
    const discountSum = lineItems.reduce((acc, item) => acc + (parseFloat(item.discountAmount) || 0), 0);
    const taxableValSum = isNetSubtotalReceipt ? subTotalSum : subTotalSum - discountSum;
    const totalGstSum = lineItems.reduce(
      (acc, item) =>
        acc + (parseFloat(item.cgstAmount) || 0) + (parseFloat(item.sgstAmount) || 0) + (parseFloat(item.igstAmount) || 0),
      0
    );
    const netTotalSum = taxableValSum + totalGstSum;
    const totalQty = lineItems.reduce((acc, item) => acc + item.quantity, 0);

    const rxDisplay = resolvePrescriptionDisplaySections(
      prescriptions,
      invoice?.createdAt || data?.order?.createdAt,
      rxMatchOpts
    );
    const metaRx = rxDisplay.metaRx;
    const primaryTypeMeta = rxDisplay.primaryTypeMeta;
    const hasPrescription = rxDisplay.hasPrescription;
    const rxCategory = hasPrescription ? primaryTypeMeta.label : "";
    const rxDoctorName = metaRx?.doctorName || (metaRx as any)?.prescribedBy || "";
    const rxNumber = metaRx?.rxNumber || "";

    return (
      <>
        {/* Strict Print CSS Overrides for Receipt */}
        <style
          dangerouslySetInnerHTML={{
            __html: `
              @media print {
                aside, 
                header, 
                nav, 
                button, 
                .print\\:hidden, 
                [data-sidebar],
                [data-topbar],
                [role="navigation"],
                [role="banner"],
                [data-sonner-toaster], 
                [data-sonner-toast], 
                .toaster, 
                div[aria-live="polite"], 
                div[aria-live="assertive"] {
                  display: none !important;
                  visibility: hidden !important;
                  width: 0 !important;
                  height: 0 !important;
                  overflow: hidden !important;
                  opacity: 0 !important;
                  pointer-events: none !important;
                }

                html,
                body {
                  height: auto !important;
                  min-height: auto !important;
                  max-height: none !important;
                  overflow: visible !important;
                  position: static !important;
                  background: white !important;
                  background-color: white !important;
                  padding: 0 !important;
                  margin: 0 !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }

                .flex.h-screen.overflow-hidden,
                .flex-col.h-screen,
                div[class*="h-screen"],
                div[class*="overflow-hidden"],
                div[class*="overflow-y-auto"],
                div[class*="overflow-x-auto"],
                main,
                #root,
                #__next {
                  display: block !important;
                  height: auto !important;
                  min-height: auto !important;
                  max-height: none !important;
                  width: 100% !important;
                  overflow: visible !important;
                  position: static !important;
                  background: white !important;
                  padding: 0 !important;
                  margin: 0 !important;
                  border: none !important;
                  box-shadow: none !important;
                }

                @page {
                  size: A4 portrait;
                  margin: 10mm;
                }

                #invoice-print-area,
                .print-container {
                  display: block !important;
                  visibility: visible !important;
                  border: none !important;
                  box-shadow: none !important;
                  padding: 0 !important;
                  margin: 0 auto !important;
                  max-width: 100% !important;
                  width: 100% !important;
                  background: transparent !important;
                  position: static !important;
                  overflow: visible !important;
                }

                * {
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
              }
            `,
          }}
        />

        <div className="w-full max-w-full overflow-x-auto flex justify-center py-2 print:overflow-visible print:p-0 print:w-auto">
          {/* Receipt Paper Card Container */}
          <div
            id="invoice-print-area"
            className="print-container bg-white border border-slate-200 shadow-md rounded-xl p-8 w-[794px] max-w-[794px] shrink-0 flex flex-col gap-6 text-[10px] leading-tight select-none print:w-auto print:max-w-none"
          >
          {/* HEADER SECTION */}
          <div className="flex justify-between items-start gap-4">
            {/* Logo & Company info */}
            <div className="flex items-start gap-3 flex-1">
              {/* Eye Icon SVG Logo */}
              <div className="pt-1 text-[#0a52c3] flex-shrink-0">
                <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </div>

              <div className="space-y-1">
                <h1 className="text-xl font-black tracking-tight leading-none text-black uppercase">
                  {shopName}
                </h1>
                {shopAddress && (
                  <p className="font-semibold text-slate-600 max-w-[320px] uppercase">
                    ADDRESS : {shopAddress}
                  </p>
                )}
                {shopGstin && (
                  <p className="font-semibold text-slate-600">
                    GSTIN : <span className="font-extrabold">{shopGstin}</span>
                  </p>
                )}
                {shopCin && (
                  <p className="font-semibold text-slate-600">
                    CIN : <span className="font-extrabold">{shopCin}</span>
                  </p>
                )}
                {shopPhone && (
                  <p className="font-semibold text-slate-600">
                    PHONE : <span className="font-extrabold">{shopPhone}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Order Form Identification */}
            <div className="text-right space-y-1">
              <h2 className="text-base font-black tracking-wide text-black uppercase">
                OPTICAL ORDER FORM
              </h2>
              <p className="font-bold text-slate-800">
                ORDER FORM # - <span className="font-black text-black">{receipt.receiptNumber}</span>
              </p>
              {invoice?.invoiceNumber && (
                <p className="font-bold text-slate-600">
                  INVOICE REF: <span className="font-extrabold text-slate-800">{invoice.invoiceNumber}</span>
                </p>
              )}
              <p className="font-bold text-slate-600">
                DATE: <span className="font-extrabold text-slate-800">{formattedDate}</span>
              </p>
              <p className="font-bold text-slate-600">
                TIME: <span className="font-extrabold text-slate-800">{formattedTime}</span>
              </p>
              {invoice?.soldBy && (
                <p className="font-bold text-slate-600">
                  SOLD BY: <span className="font-extrabold text-slate-800">{invoice.soldBy}</span>
                </p>
              )}
            </div>
          </div>

          {/* Thick divider line */}
          <div className="border-b-2 border-black w-full" />

          {/* CUSTOMER & TRANSACTION BLOCKS */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-[9.5px]">
            {/* BILL TO */}
            <div className="border-r border-slate-200 pr-4 space-y-1.5">
              <h3 className="font-black text-black border-b border-slate-200 pb-1 uppercase tracking-wider">
                BILL TO,
              </h3>
              <p className="text-xs font-black text-slate-800 uppercase">{customerName}</p>
              {customer?.registrationId && (
                <p className="font-semibold text-slate-600">
                  Reg ID: <span className="font-bold text-slate-700">{customer.registrationId}</span>
                </p>
              )}
              {customerPhone && (
                <p className="font-semibold text-slate-600">
                  Phone: <span className="font-bold text-slate-700">{customerPhone}</span>
                </p>
              )}
              {customer?.email && (
                <p className="font-semibold text-slate-600 break-all">
                  Email: <span className="font-bold text-slate-700">{customer.email}</span>
                </p>
              )}
              {customer?.gstin && (
                <p className="font-semibold text-slate-600">
                  GSTIN: <span className="font-mono font-bold text-slate-700">{customer.gstin}</span>
                </p>
              )}
            </div>

            {/* SHIP TO */}
            <div className="border-r border-slate-200 pr-4 space-y-1.5">
              <h3 className="font-black text-black border-b border-slate-200 pb-1 uppercase tracking-wider">
                SHIP TO,
              </h3>
              <p className="text-xs font-black text-slate-800 uppercase">{customerName}</p>
              {customerAddress && (
                <p className="font-semibold text-slate-600 max-w-[200px] uppercase leading-relaxed">
                  {customerAddress}
                </p>
              )}
            </div>

            {/* TRANSACTION STATUS */}
            <div className="space-y-1.5">
              <h3 className="font-black text-black border-b border-slate-200 pb-1 uppercase tracking-wider">
                TRANSACTION DETAILS
              </h3>
              <div className="flex items-center gap-1.5 font-semibold text-slate-600">
                <span>TRANSACTION STATUS:</span>
                <span className={`px-2 py-0.5 rounded text-[8px] font-extrabold uppercase border ${
                  parseFloat(receipt.balanceDue) > 0
                    ? "bg-amber-50 text-amber-700 border-amber-200"
                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
                }`}>
                  {parseFloat(receipt.balanceDue) > 0 ? "PARTIAL" : "PAID"}
                </span>
              </div>
              <p className="font-semibold text-slate-600">
                PAYMENT MODE: <span className="font-extrabold text-slate-800 uppercase">{receipt.paymentMethod.replace("_", " ")} PAYMENT</span>
              </p>
              {receipt.transactionId && (
                <p className="font-semibold text-slate-600 break-all">
                  TXN ID: <span className="font-extrabold text-slate-800">{receipt.transactionId}</span>
                </p>
              )}
              {invoice?.estimatedDelivery && (
                <p className="font-semibold text-slate-600">
                  EST. DELIVERY: <span className="font-extrabold text-slate-800">{formatDateDMY(invoice.estimatedDelivery)}</span>
                </p>
              )}
            </div>
          </div>

          {/* OPTICAL PRESCRIPTION BLOCK (Controlled by customization toggle, default ON) */}
          {showPrescriptionOnBooking && hasPrescription && (
            <div className="space-y-1.5 border border-slate-300 rounded-lg p-2.5 bg-slate-50/30">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-black text-black uppercase tracking-wider text-[9.5px]">
                    OPTICAL PRESCRIPTION (RX DETAILS)
                  </h3>
                  {rxCategory && (
                    <span className={`text-[8px] font-extrabold uppercase px-1.5 py-0.2 rounded border ${primaryTypeMeta.badgeClassName}`}>
                      {rxCategory}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-[8.5px] font-bold text-slate-600">
                  {rxDoctorName && (
                    <span>DOCTOR/OPTOM: <span className="text-black font-extrabold">{rxDoctorName}</span></span>
                  )}
                  {rxNumber && (
                    <span>RX NO: <span className="text-black font-extrabold">{rxNumber}</span></span>
                  )}
                </div>
              </div>

              <PrescriptionClinicalTable
                sections={rxDisplay.sections}
                isDualDistinct={rxDisplay.isDualDistinct}
              />

              {/* Optional Lens Type / Frame / Notes row if present */}
              {(metaRx?.lensType || metaRx?.frameName || metaRx?.notes || metaRx?.specialInstructions) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[8px] font-semibold text-slate-600 pt-0.5">
                  {metaRx.lensType && (
                    <span>LENS TYPE: <span className="font-extrabold text-slate-800">{metaRx.lensType}</span></span>
                  )}
                  {metaRx.frameName && (
                    <span>FRAME: <span className="font-extrabold text-slate-800">{metaRx.frameName}</span></span>
                  )}
                  {metaRx.notes && (
                    <span>NOTES: <span className="font-extrabold text-slate-800">{metaRx.notes}</span></span>
                  )}
                  {metaRx.specialInstructions && (
                    <span>INSTRUCTIONS: <span className="font-extrabold text-slate-800">{metaRx.specialInstructions}</span></span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* LINE ITEMS TABLE */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-300 text-[8.5px] leading-tight">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-300 text-center font-bold text-slate-700 uppercase">
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[4%]">SR. NO.</th>
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[20%]">ORDER DETAILS</th>
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[28%]">PRODUCT DESCRIPTION</th>
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[6%]">QTY</th>
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[8%]">RATE/PCS</th>
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[8%]">SUB TOTAL</th>
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[8%]">DISCOUNT</th>
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[6%]">ADDITIONAL AMOUNT</th>
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[8%]">TAXABLE VALUE</th>
                  <th className="border-r border-slate-300 py-1.5 px-0.5 w-[5%]">SGST %</th>
                  <th className="border-r border-slate-300 py-1.5 px-0.5 w-[5%]">CGST %</th>
                  <th className="border-r border-slate-300 py-1.5 px-0.5 w-[5%]">IGST %</th>
                  <th className="border-r border-slate-300 py-1.5 px-1 w-[8%]">GST</th>
                  <th className="py-1.5 px-1 w-[10%]">AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                {lineItems.map((item, idx) => {
                  const resolved = resolveInvoiceLineDisplay(item, isNetSubtotalReceipt);
                  const taxableValue = resolved.taxable;
                  const gstAmount = resolved.gst;
                  const totalAmount = resolved.amount;

                  return (
                    <tr key={item.id} className="border-b border-slate-200 text-slate-800">
                      {/* SR. NO. */}
                      <td className="border-r border-slate-200 py-2 text-center font-bold">
                        {idx + 1}
                      </td>

                      {/* ORDER DETAILS */}
                      <td className="border-r border-slate-200 py-2 px-1.5 font-semibold uppercase leading-normal">
                        <div className="font-bold text-slate-800 break-all">
                          {item.sku || "N/A"}
                        </div>
                        <div className="text-[7.5px] text-slate-500">
                          {formattedDate}
                        </div>
                        {item.brand && (
                          <div className="text-[7.5px] text-slate-500 font-bold break-all">
                            {item.brand}
                          </div>
                        )}
                      </td>

                      {/* PRODUCT DESCRIPTION */}
                      <td className="border-r border-slate-200 py-2 px-1.5 font-semibold leading-normal">
                        <div className="font-extrabold text-slate-800 uppercase break-all">
                          {item.description}
                        </div>

                        {item.hsnCode && (
                          <div className="text-[7px] leading-none font-bold text-slate-600 mt-0.5 inline-flex items-center gap-0.5 tracking-tight">
                            <span className="text-[6.5px] uppercase font-bold text-slate-400">HSN:</span>
                            <span className="font-mono font-bold text-slate-800">{item.hsnCode}</span>
                          </div>
                        )}
                      </td>

                      {/* QTY */}
                      <td className="border-r border-slate-200 py-2 text-center font-bold text-slate-700">
                        {item.quantity} pcs
                      </td>

                      {/* RATE/PCS */}
                      <td className="border-r border-slate-200 py-2 px-1 text-right font-semibold">
                        {parseFloat(item.unitPrice).toFixed(2)}
                      </td>

                      {/* SUB TOTAL */}
                      <td className="border-r border-slate-200 py-2 px-1 text-right font-bold">
                        {parseFloat(item.subtotal).toFixed(2)}
                      </td>

                      {/* DISCOUNT */}
                      <td className="border-r border-slate-200 py-2 px-1 text-right font-semibold text-rose-600">
                        {parseFloat(item.discountAmount) > 0 ? parseFloat(item.discountAmount).toFixed(2) : "0.00"}
                      </td>

                      {/* ADDITIONAL AMOUNT */}
                      <td className="border-r border-slate-200 py-2 px-1 text-right font-semibold text-slate-400">
                        0.00
                      </td>

                      {/* TAXABLE VALUE */}
                      <td className="border-r border-slate-200 py-2 px-1 text-right font-bold text-slate-800">
                        {taxableValue.toFixed(2)}
                      </td>

                      {/* SGST % */}
                      <td className="border-r border-slate-200 py-2 text-center font-semibold text-slate-500">
                        {parseFloat(item.sgstPercent) > 0 ? `${parseFloat(item.sgstPercent)}%` : "-"}
                      </td>

                      {/* CGST % */}
                      <td className="border-r border-slate-200 py-2 text-center font-semibold text-slate-500">
                        {parseFloat(item.cgstPercent) > 0 ? `${parseFloat(item.cgstPercent)}%` : "-"}
                      </td>

                      {/* IGST % */}
                      <td className="border-r border-slate-200 py-2 text-center font-semibold text-slate-500">
                        {parseFloat(item.igstPercent) > 0 ? `${parseFloat(item.igstPercent)}%` : "-"}
                      </td>

                      {/* GST */}
                      <td className="border-r border-slate-200 py-2 px-1 text-right font-semibold text-slate-700">
                        {gstAmount > 0 ? gstAmount.toFixed(2) : "0.00"}
                      </td>

                      {/* AMOUNT */}
                      <td className="py-2 px-1 text-right font-black text-slate-900">
                        {totalAmount.toFixed(2)}
                      </td>
                    </tr>
                  );
                })}

                {/* TABLE TOTALS FOOTER */}
                <tr className="bg-slate-50 font-black text-slate-800 text-center uppercase border-t border-slate-300">
                  <td className="border-r border-slate-300 py-2" colSpan={2}>
                    Line Total
                  </td>
                  <td className="border-r border-slate-300 py-2"></td>
                  <td className="border-r border-slate-300 py-2 text-center">{totalQty}</td>
                  <td className="border-r border-slate-300 py-2"></td>
                  <td className="border-r border-slate-300 py-2 px-1 text-right">{subTotalSum.toFixed(2)}</td>
                  <td className="border-r border-slate-300 py-2 px-1 text-right text-rose-600">{discountSum.toFixed(2)}</td>
                  <td className="border-r border-slate-300 py-2 px-1 text-right">0.00</td>
                  <td className="border-r border-slate-300 py-2 px-1 text-right">{taxableValSum.toFixed(2)}</td>
                  <td className="border-r border-slate-300 py-2" colSpan={3}></td>
                  <td className="border-r border-slate-300 py-2 px-1 text-right">{totalGstSum.toFixed(2)}</td>
                  <td className="py-2 px-1 text-right text-black">{netTotalSum.toFixed(2)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* BOTTOM SECTION */}
          <div className="flex flex-col sm:flex-row justify-between items-start gap-8 mt-4">
            {/* Note and disclaimer */}
            <div className="flex-1 space-y-4 max-w-[360px]">
              {parseFloat(receipt.balanceDue) > 0 ? (
                <p className="font-semibold text-slate-600 leading-relaxed italic">
                  &quot;Please keep this Order Form for future reference until the total outstanding balance of{" "}
                  <span className="font-black text-rose-600">{formatCurrency(receipt.balanceDue)}</span> is cleared.
                  Full delivery of prescription eyewear will occur upon final settlement.&quot;
                </p>
              ) : (
                <p className="font-semibold text-slate-600 leading-relaxed italic">
                  &quot;Thank you for completing your payment transaction. Your account has been cleared in full.&quot;
                </p>
              )}

              <p className="font-extrabold text-slate-800 uppercase tracking-wide">
                THANK YOU FOR CHOOSING {shopName}.
              </p>
            </div>

            {/* Receipt Math Summary */}
            <div className="w-full sm:w-[240px] space-y-2 text-[9.5px]">
              <div className="flex justify-between font-bold text-slate-600">
                <span>{isNetSubtotalReceipt ? "TAXABLE VALUE :" : "SUB TOTAL :"}</span>
                <span>₹{subTotalSum.toFixed(2)}</span>
              </div>
              {isNetSubtotalReceipt && totalGstSum > 0 && (
                <div className="flex justify-between font-bold text-slate-600">
                  <span>GST (INCLUDED) :</span>
                  <span>₹{totalGstSum.toFixed(2)}</span>
                </div>
              )}
              {discountSum > 0 && (
                <div className="flex justify-between font-bold text-rose-600">
                  <span>
                    {isNetSubtotalReceipt
                      ? "DISCOUNT (INCL.) :"
                      : `DISCOUNT (${subTotalSum > 0 ? ((discountSum / subTotalSum) * 100).toFixed(0) : "0"}%) :`}
                  </span>
                  <span>-₹{discountSum.toFixed(2)}</span>
                </div>
              )}
              {parseFloat(invoice.creditApplied || "0") > 0 && (
                <div className="flex justify-between font-bold text-emerald-700">
                  <span>STORE CREDIT APPLIED :</span>
                  <span>-₹{parseFloat(invoice.creditApplied).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between font-black text-slate-900 border-b border-slate-200 pb-1.5">
                <span>NET TOTAL :</span>
                <span>₹{netTotalSum.toFixed(2)}</span>
              </div>

              {/* Amount Paid block */}
              <div className="flex justify-between items-center bg-slate-100 py-1.5 px-3 rounded font-black text-slate-800 text-[10px]">
                <span>AMOUNT PAID TODAY</span>
                <span className="text-slate-900">₹{parseFloat(receipt.amountPaid).toFixed(2)}</span>
              </div>

              {/* Remaining Balance block */}
              <div className="flex justify-between items-center border border-rose-200/60 bg-rose-50/20 py-1.5 px-3 rounded font-black text-rose-600 text-[10px]">
                <span>REMAINING BALANCE</span>
                <span className="font-black">₹{parseFloat(receipt.balanceDue).toFixed(2)}</span>
              </div>
            </div>
          </div>

          {/* Divider dotted line */}
          <div className="border-b border-slate-200 border-dashed w-full pt-4" />

          {/* SIGNATURE SECTION */}
          <div className="flex justify-end pt-8">
            <div className="text-center w-[200px] space-y-1">
              <div className="border-b border-slate-800 w-full mb-1" />
              <h4 className="font-black text-slate-900 uppercase">AUTHORITY SIGNATURE</h4>
              <p className="font-semibold text-slate-500">For {shopName}</p>
            </div>
          </div>
        </div>
      </div>
    </>
    );
  } else {
    // -------------------------------------------------------------
    // PRESCRIPTION MODE (Inspired directly by Optical Order Form & Rx Card)
    // -------------------------------------------------------------
    const rxDisplay = resolvePrescriptionDisplaySections(
      prescriptions,
      invoice?.createdAt || data?.order?.createdAt,
      rxMatchOpts
    );
    const metaRx = rxDisplay.metaRx;
    const primaryTypeMeta = rxDisplay.primaryTypeMeta;
    const hasPrescription = rxDisplay.hasPrescription;

    const rxDateSource =
      metaRx?.prescribedAt || metaRx?.createdAt || data?.order?.createdAt || invoice?.createdAt || new Date();
    const formattedDate =
      formatReceiptDate(rxDateSource) || formatReceiptDate(invoice?.createdAt) || formatReceiptDate(new Date());
    const formattedTime =
      formatReceiptTime(metaRx?.createdAt || invoice?.createdAt);

    const rxCategory = hasPrescription ? primaryTypeMeta.label : "";
    const rxDoctorName = metaRx?.doctorName || metaRx?.prescribedBy || "";
    const rxNumber =
      metaRx?.rxNumber || data?.order?.orderNumber || invoice?.invoiceNumber || "RX-CARD";
    const orderRef = data?.order?.orderNumber || invoice?.invoiceNumber || "";
    const rxEstimatedDelivery = metaRx?.estimatedDelivery || invoice?.estimatedDelivery || null;
    const shopEmail = shopDetails.email || "";

    const ipdVal =
      metaRx?.pdRight && metaRx?.pdLeft
        ? `R: ${metaRx.pdRight}mm / L: ${metaRx.pdLeft}mm`
        : metaRx?.pd
        ? `${metaRx.pd}mm`
        : "";

    const medicalHistoryText =
      (metaRx as any)?.medicalHistory || (customer as any)?.medicalHistory || "";

    return (
      <>
        {/* Strict Print CSS Overrides matching Order Form */}
        <style
          dangerouslySetInnerHTML={{
            __html: `
              @media print {
                aside,
                header,
                nav,
                button,
                .print\\:hidden,
                [data-sidebar],
                [data-topbar],
                [role="navigation"],
                [role="banner"],
                [data-sonner-toaster],
                [data-sonner-toast],
                .toaster,
                div[aria-live="polite"],
                div[aria-live="assertive"] {
                  display: none !important;
                  visibility: hidden !important;
                  width: 0 !important;
                  height: 0 !important;
                  overflow: hidden !important;
                  opacity: 0 !important;
                  pointer-events: none !important;
                }

                html,
                body {
                  height: auto !important;
                  min-height: auto !important;
                  max-height: none !important;
                  overflow: visible !important;
                  position: static !important;
                  background: white !important;
                  background-color: white !important;
                  padding: 0 !important;
                  margin: 0 !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }

                .flex.h-screen.overflow-hidden,
                .flex-col.h-screen,
                div[class*="h-screen"],
                div[class*="overflow-hidden"],
                div[class*="overflow-y-auto"],
                div[class*="overflow-x-auto"],
                main,
                #root,
                #__next {
                  display: block !important;
                  height: auto !important;
                  min-height: auto !important;
                  max-height: none !important;
                  width: 100% !important;
                  overflow: visible !important;
                  position: static !important;
                  background: white !important;
                  padding: 0 !important;
                  margin: 0 !important;
                  border: none !important;
                  box-shadow: none !important;
                }

                @page {
                  size: A4 portrait;
                  margin: 0 !important;
                }

                #invoice-print-area,
                .print-container {
                  display: flex !important;
                  flex-direction: column !important;
                  gap: 20px !important;
                  visibility: visible !important;
                  border: none !important;
                  box-shadow: none !important;
                  border-radius: 0 !important;
                  padding: 12mm !important;
                  margin: 0 auto !important;
                  width: 210mm !important;
                  max-width: 210mm !important;
                  background: white !important;
                  position: static !important;
                  overflow: visible !important;
                  box-sizing: border-box !important;
                }

                * {
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
              }
            `,
          }}
        />

        <div className="w-full max-w-full overflow-x-auto flex justify-center py-2 print:overflow-visible print:p-0 print:w-auto">
          {/* Order-Form-Inspired Clinical Eye Prescription Canvas */}
          <div
            id="invoice-print-area"
            className="print-container bg-white border border-slate-200 shadow-md rounded-xl p-8 w-[794px] max-w-[794px] shrink-0 flex flex-col gap-6 text-[10px] leading-tight select-none print:w-auto print:max-w-none"
          >
            {/* HEADER SECTION */}
            <div className="flex justify-between items-start gap-4 border-b border-slate-900 pb-4">
              <div className="flex items-start gap-3 flex-1">
                <div className="pt-1 text-[#0a52c3] flex-shrink-0">
                  <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </div>

                <div className="space-y-1">
                  <h1 className="text-xl font-black tracking-tight leading-none text-black uppercase">
                    {shopName}
                  </h1>
                  {shopAddress && (
                    <p className="font-semibold text-slate-600 max-w-[320px] uppercase">
                      ADDRESS : {shopAddress}
                    </p>
                  )}
                  {printRxShowGstin && shopGstin && (
                    <p className="font-semibold text-slate-600">
                      GSTIN : <span className="font-extrabold">{shopGstin}</span>
                    </p>
                  )}
                  {shopPhone && (
                    <p className="font-semibold text-slate-600">
                      PHONE : <span className="font-extrabold">{shopPhone}</span>
                    </p>
                  )}
                  {shopEmail && (
                    <p className="font-semibold text-slate-600">
                      EMAIL : <span className="font-extrabold">{shopEmail}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Prescription Identification */}
              <div className="text-right space-y-1">
                <h2 className="text-base font-black tracking-wide text-black uppercase">
                  OPTICAL PRESCRIPTION
                </h2>
                <p className="font-bold text-slate-800">
                  RX NO - <span className="font-black text-black">{rxNumber}</span>
                </p>
                {orderRef && orderRef !== rxNumber && (
                  <p className="font-bold text-slate-600">
                    ORDER REF: <span className="font-extrabold text-slate-800">{orderRef}</span>
                  </p>
                )}
                <p className="font-bold text-slate-600">
                  DATE: <span className="font-extrabold text-slate-800">{formattedDate}</span>
                </p>
                {formattedTime && (
                  <p className="font-bold text-slate-600">
                    TIME: <span className="font-extrabold text-slate-800">{formattedTime}</span>
                  </p>
                )}
                {rxDoctorName && (
                  <p className="font-bold text-slate-600">
                    OPTOMETRIST: <span className="font-extrabold text-slate-800">{rxDoctorName}</span>
                  </p>
                )}
              </div>
            </div>



            {/* PATIENT & CLINICAL ATTRIBUTION BLOCKS */}
            <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-6 text-[9.5px]">
              {/* PATIENT DETAILS */}
              <div className="border-r border-slate-200 pr-4 space-y-1.5">
                <h3 className="font-black text-black border-b border-slate-200 pb-1 uppercase tracking-wider">
                  PATIENT DETAILS,
                </h3>
                <p className="text-xs font-black text-slate-800 uppercase">{customerName}</p>
                {customer?.registrationId && (
                  <p className="font-semibold text-slate-600">
                    Reg ID: <span className="font-bold text-slate-700">{customer.registrationId}</span>
                  </p>
                )}
                {customerPhone && (
                  <p className="font-semibold text-slate-600">
                    Phone: <span className="font-bold text-slate-700">{customerPhone}</span>
                  </p>
                )}
                {customer?.email && (
                  <p className="font-semibold text-slate-600 break-all">
                    Email: <span className="font-bold text-slate-700">{customer.email}</span>
                  </p>
                )}
              </div>

              {/* PATIENT ADDRESS */}
              <div className="border-r border-slate-200 pr-4 space-y-1.5">
                <h3 className="font-black text-black border-b border-slate-200 pb-1 uppercase tracking-wider">
                  PATIENT ADDRESS,
                </h3>
                <p className="text-xs font-black text-slate-800 uppercase">{customerName}</p>
                {(customerAddress || patientState) && (
                  <p className="font-semibold text-slate-600 max-w-[200px] uppercase leading-relaxed">
                    {[customerAddress, patientState].filter(Boolean).join(", ")}
                  </p>
                )}
              </div>

              {/* CLINICAL SUMMARY */}
              <div className="space-y-1.5">
                <h3 className="font-black text-black border-b border-slate-200 pb-1 uppercase tracking-wider">
                  CLINICAL DETAILS
                </h3>
                {rxCategory && (
                  <div className="flex items-center gap-1.5 font-semibold text-slate-600">
                    <span>PRESCRIPTION TYPE:</span>
                    <span className={`px-2 py-0.5 rounded text-[8px] font-extrabold uppercase border ${primaryTypeMeta.badgeClassName}`}>
                      {rxCategory}
                    </span>
                  </div>
                )}
                <p className="font-semibold text-slate-600">
                  PRESCRIBED BY: <span className="font-extrabold text-slate-800 uppercase">{rxDoctorName || "IN-HOUSE OPTOMETRIST"}</span>
                </p>
                {ipdVal && (
                  <p className="font-semibold text-slate-600">
                    P.D. / I.P.D.: <span className="font-extrabold text-slate-800">{ipdVal}</span>
                  </p>
                )}
                {rxEstimatedDelivery && (
                  <p className="font-semibold text-slate-600">
                    EST. DELIVERY: <span className="font-extrabold text-slate-800">{formatDateDMY(rxEstimatedDelivery)}</span>
                  </p>
                )}
              </div>
            </div>

            {/* OPTICAL PRESCRIPTION BLOCK */}
            <div className="space-y-2.5 border border-slate-300 rounded-lg p-3.5 bg-slate-50/30">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <div className="flex items-center gap-2">
                  <h3 className="font-black text-black uppercase tracking-wider text-[10.5px]">
                    OPTICAL PRESCRIPTION (RX DETAILS)
                  </h3>
                  {rxCategory && (
                    <span className={`text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded border ${primaryTypeMeta.badgeClassName}`}>
                      {rxCategory}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-[8.5px] font-bold text-slate-600">
                  {rxDoctorName && (
                    <span>DOCTOR/OPTOM: <span className="text-black font-extrabold">{rxDoctorName}</span></span>
                  )}
                  <span>RX NO: <span className="text-black font-extrabold">{rxNumber}</span></span>
                </div>
              </div>

              {hasPrescription ? (
                <PrescriptionClinicalTable
                  sections={rxDisplay.sections}
                  isDualDistinct={rxDisplay.isDualDistinct}
                />
              ) : (
                <div className="bg-white border border-slate-200 rounded py-6 px-4 text-center space-y-1">
                  <p className="font-black text-slate-800 uppercase text-[10.5px]">
                    No Refractive Eye Prescription Recorded
                  </p>
                  <p className="font-semibold text-slate-500 text-[9.5px]">
                    Distance or near optical power measurements have not been recorded for this order yet.
                  </p>
                </div>
              )}

              {/* Lens Type / Frame / Clinical Remarks (matching Order Form metadata line) */}
              {printRxShowMedicalHistory &&
                (metaRx?.lensType || metaRx?.frameName || metaRx?.notes || metaRx?.specialInstructions || medicalHistoryText) && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[8.5px] font-semibold text-slate-600 pt-1">
                    {metaRx?.lensType && (
                      <span>LENS TYPE: <span className="font-extrabold text-slate-800">{metaRx.lensType}</span></span>
                    )}
                    {metaRx?.frameName && (
                      <span>FRAME: <span className="font-extrabold text-slate-800">{metaRx.frameName}</span></span>
                    )}
                    {medicalHistoryText && (
                      <span>MEDICAL HISTORY: <span className="font-extrabold text-slate-800">{medicalHistoryText}</span></span>
                    )}
                    {metaRx?.notes && (
                      <span>NOTES: <span className="font-extrabold text-slate-800">{metaRx.notes}</span></span>
                    )}
                    {metaRx?.specialInstructions && (
                      <span>INSTRUCTIONS: <span className="font-extrabold text-slate-800">{metaRx.specialInstructions}</span></span>
                    )}
                  </div>
                )}
            </div>

            {/* PRICE-FREE ORDERED EYEWEAR DETAILS (Matching Order Form Table Grammar) */}
            {printRxShowEyewearDetails && lineItems.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-slate-300 text-[8.5px] leading-tight">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-300 text-center font-bold text-slate-700 uppercase">
                      <th className="border-r border-slate-300 py-1.5 px-1.5 w-[8%]">SR. NO.</th>
                      <th className="border-r border-slate-300 py-1.5 px-2 w-[26%] text-left">ORDER DETAILS</th>
                      <th className="border-r border-slate-300 py-1.5 px-2 w-[56%] text-left">PRODUCT DESCRIPTION</th>
                      <th className="py-1.5 px-1.5 w-[10%]">QTY</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lineItems.map((item, idx) => (
                      <tr key={item.id || idx} className="border-b border-slate-200 text-slate-800">
                        <td className="border-r border-slate-200 py-2 text-center font-bold">
                          {idx + 1}
                        </td>
                        <td className="border-r border-slate-200 py-2 px-2 font-semibold uppercase leading-normal">
                          <div className="font-bold text-slate-800 break-all">
                            {item.sku || "OPTICAL ITEM"}
                          </div>
                          {item.brand && (
                            <div className="text-[7.5px] text-slate-500 font-bold break-all">
                              {item.brand}
                            </div>
                          )}
                        </td>
                        <td className="border-r border-slate-200 py-2 px-2 font-semibold leading-normal">
                          <div className="font-extrabold text-slate-800 uppercase break-all">
                            {item.description}
                          </div>
                          {item.category && (
                            <div className="text-[7.5px] text-slate-500 uppercase font-bold mt-0.5">
                              {resolveOpticalCategory(item.category, item.description).name}
                            </div>
                          )}
                        </td>
                        <td className="py-2 text-center font-bold text-slate-700">
                          {item.quantity} pcs
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* BOTTOM SECTION (Matching Order Form Advisory Quote & Sign-off) */}
            <div className="flex flex-col sm:flex-row justify-between items-start gap-8 mt-2">
              <div className="flex-1 space-y-3 max-w-[420px]">
                <p className="font-semibold text-slate-600 leading-relaxed italic">
                  &quot;{prescriptionAdvisoryNote}&quot;
                </p>
                <p className="font-extrabold text-slate-800 uppercase tracking-wide">
                  THANK YOU FOR CHOOSING {shopName}.
                </p>
              </div>
            </div>

            {/* Divider dotted line */}
            <div className="border-b border-slate-200 border-dashed w-full pt-2" />

            {/* SIGNATURE SECTION */}
            <div className="flex justify-end pt-6">
              <div className="text-center w-[200px] space-y-1">
                <div className="border-b border-slate-800 w-full mb-1" />
                <h4 className="font-black text-slate-900 uppercase">
                  {printRxShowDoctorSignature ? "OPTOMETRIST SIGNATURE" : "AUTHORITY SIGNATURE"}
                </h4>
                {printRxShowDoctorSignature && rxDoctorName && (
                  <p className="font-bold text-slate-700">{rxDoctorName}</p>
                )}
                <p className="font-semibold text-slate-500">For {shopName}</p>
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }
}
