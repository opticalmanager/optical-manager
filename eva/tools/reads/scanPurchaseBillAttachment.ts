import { z } from "zod";
import {
  capDetailRows,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";
import {
  PurchaseBillAdapterError,
  scanPurchaseBillAttachments,
} from "@/eva/adapters/purchaseBillAdapter";

const scanPurchaseBillSchema = strictNoTenantFields({
  attachmentIds: z
    .array(z.string().uuid())
    .min(1)
    .max(5)
    .describe(
      "Attachment UUIDs of the uploaded purchase bill image(s) or PDF(s) to extract via Scan with AI."
    ),
});

export const scanPurchaseBillAttachmentTool: EvaToolDefinition<
  typeof scanPurchaseBillSchema
> = {
  name: "scan_purchase_bill_attachment",
  domain: "inventory",
  description:
    "Extracts structured supplier bill data (vendor, GSTIN, invoice number/date, tax type, line items, HSN, optical specs, and totals) from uploaded image/PDF attachments using Scan with AI, caching results per attachment. Read-only — never mutates CRM tables.",
  inputSchema: scanPurchaseBillSchema,
  async execute(input, ctx) {
    try {
      const scanRes = await scanPurchaseBillAttachments({
        attachmentIds: input.attachmentIds,
        organizationId: ctx.organizationId,
        ownerUserId: ctx.ownerUserId,
      });

      const bill = scanRes.extractedBill;
      const formattedRows = bill.items.map((item, idx) => ({
        "#": idx + 1,
        productName: item.productName,
        category: item.category,
        billCode: item.productCode || "-",
        hsn: item.hsnCode || "-",
        qty: item.quantity,
        unitRate: item.unitPrice,
        gstPct: item.gstPercent,
        total: item.totalPurchasePrice,
        retailPrice: item.retailPrice || 0,
        specs: [
          item.brand,
          item.model || item.modelNumber,
          item.color,
          item.size,
          item.refractiveIndex,
          item.modality,
        ]
          .filter(Boolean)
          .join(" / ") || "-",
      }));

      const capped = capDetailRows(formattedRows, 25);
      const totalQty = bill.items.reduce(
        (sum, it) => sum + (Number(it.quantity) || 0),
        0
      );

      const warningText =
        scanRes.warnings.length > 0
          ? ` Warnings: ${scanRes.warnings.join(" ")}`
          : "";

      return {
        summaryText: `Scanned purchase bill (${scanRes.freshCount} fresh OCR, ${scanRes.cachedCount} cached): Vendor "${bill.vendorName || "Unknown"}"${bill.matchedVendorId ? " (matched)" : " (new/unmatched)"}, Invoice #${bill.invoiceNumber || "N/A"} dated ${bill.invoiceDate || "N/A"}, ${bill.items.length} line item(s), ${totalQty} unit(s), Grand Total ₹${(bill.totalAmount ?? 0).toFixed(2)}, GST ₹${(bill.totalGst ?? 0).toFixed(2)}.${warningText}`,
        metrics: [
          { label: "Vendor", value: bill.vendorName || "Unknown" },
          { label: "Invoice #", value: bill.invoiceNumber || "N/A" },
          { label: "Line Items", value: bill.items.length },
          { label: "Total Units", value: totalQty },
          {
            label: "Total GST",
            value: `₹${(bill.totalGst ?? 0).toFixed(2)}`,
          },
          {
            label: "Grand Total",
            value: `₹${(bill.totalAmount ?? 0).toFixed(2)}`,
          },
        ],
        table:
          capped.rows.length > 0
            ? {
                columns: [
                  "#",
                  "productName",
                  "category",
                  "billCode",
                  "hsn",
                  "qty",
                  "unitRate",
                  "gstPct",
                  "total",
                  "retailPrice",
                  "specs",
                ],
                rows: capped.rows,
              }
            : undefined,
        summaryTotals: {
          vendorName: bill.vendorName || "Unknown",
          matchedVendorId: bill.matchedVendorId || "",
          isNewVendor: bill.isNewVendor ? "true" : "false",
          invoiceNumber: bill.invoiceNumber || "",
          invoiceDate: bill.invoiceDate || "",
          taxType: bill.taxType || "SGST_CGST",
          lineItems: bill.items.length,
          totalQty,
          totalGst: bill.totalGst ?? 0,
          totalAmount: bill.totalAmount ?? 0,
          warningsCount: scanRes.warnings.length,
        },
        totalCount: bill.items.length,
        truncated: capped.truncated,
      };
    } catch (err: unknown) {
      if (err instanceof PurchaseBillAdapterError) {
        return {
          summaryText: `Scan failed (${err.code}): ${err.message}`,
          totalCount: 0,
          truncated: false,
        };
      }
      throw err;
    }
  },
};
