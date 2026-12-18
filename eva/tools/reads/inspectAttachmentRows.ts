import { z } from "zod";
import { getAttachmentsByIds } from "@/eva/repositories/evaAttachments";
import {
  capDetailRows,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const inspectAttachmentRowsSchema = strictNoTenantFields({
  attachmentId: z.string().uuid().describe("UUID of the uploaded spreadsheet attachment."),
  sheetName: z.string().trim().max(100).optional(),
  searchQuery: z.string().trim().max(120).optional(),
  columnFilter: z
    .object({
      column: z.string().trim().min(1).max(100),
      contains: z.string().trim().max(120),
    })
    .optional(),
  offset: z.number().int().min(0).max(5000).optional(),
  limit: z.number().int().min(1).max(25).optional(),
});

export const inspectAttachmentRowsTool: EvaToolDefinition<
  typeof inspectAttachmentRowsSchema
> = {
  name: "inspect_attachment_rows",
  domain: "overview",
  description:
    "Searches, filters, and paginates rows inside an uploaded Excel (.xlsx/.xls) or CSV spreadsheet attachment owned by the current Owner.",
  inputSchema: inspectAttachmentRowsSchema,
  async execute(input, ctx) {
    const [attachment] = await getAttachmentsByIds({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      attachmentIds: [input.attachmentId],
    });

    if (!attachment) {
      return {
        summaryText: "Attachment not found or access denied.",
        metrics: [],
        summaryTotals: { totalRows: 0 },
        totalCount: 0,
        truncated: false,
      };
    }

    if (attachment.fileCategory !== "spreadsheet" || !attachment.parsedSpreadsheet) {
      return {
        summaryText: `Attachment "${attachment.fileName}" is not a parsed spreadsheet.`,
        metrics: [],
        summaryTotals: { totalRows: 0 },
        totalCount: 0,
        truncated: false,
      };
    }

    const sheets = attachment.parsedSpreadsheet.sheets || [];
    const targetSheet = input.sheetName
      ? sheets.find(
          (s) => s.name.toLowerCase() === input.sheetName!.trim().toLowerCase()
        )
      : sheets[0];

    if (!targetSheet) {
      return {
        summaryText: `Sheet "${input.sheetName}" not found in "${attachment.fileName}". Available sheets: ${sheets.map((s) => s.name).join(", ")}.`,
        metrics: [],
        summaryTotals: { totalRows: 0 },
        totalCount: 0,
        truncated: false,
      };
    }

    let filtered = targetSheet.rows || [];

    if (input.columnFilter) {
      const colLower = input.columnFilter.column.toLowerCase();
      const matchedHeader =
        targetSheet.headers.find((h) => h.toLowerCase() === colLower) ||
        input.columnFilter.column;
      const needle = input.columnFilter.contains.toLowerCase();
      filtered = filtered.filter((row) =>
        String(row[matchedHeader] ?? "")
          .toLowerCase()
          .includes(needle)
      );
    }

    if (input.searchQuery?.trim()) {
      const q = input.searchQuery.trim().toLowerCase();
      filtered = filtered.filter((row) =>
        Object.values(row).some((v) =>
          String(v ?? "")
            .toLowerCase()
            .includes(q)
        )
      );
    }

    const offset = input.offset ?? 0;
    const limit = Math.min(Math.max(input.limit ?? 25, 1), 25);
    const sliced = filtered.slice(offset, offset + limit);
    const capped = capDetailRows(sliced, limit);

    return {
      summaryText: `Spreadsheet "${attachment.fileName}" (sheet "${targetSheet.name}"): ${filtered.length} matching row(s) out of ${targetSheet.totalRows} total. Showing rows ${offset + 1}–${offset + capped.rows.length}.`,
      metrics: [
        { label: "Total Sheet Rows", value: targetSheet.totalRows },
        { label: "Matching Rows", value: filtered.length },
        { label: "Columns", value: targetSheet.headers.length },
      ],
      table:
        targetSheet.headers.length > 0 && capped.rows.length > 0
          ? {
              columns: targetSheet.headers.slice(0, 12),
              rows: capped.rows,
            }
          : undefined,
      summaryTotals: {
        totalSheetRows: targetSheet.totalRows,
        matchingRows: filtered.length,
        offset,
        returnedRows: capped.rows.length,
      } as Record<string, string | number>,
      totalCount: filtered.length,
      truncated: filtered.length > offset + capped.rows.length,
    };
  },
};
