import * as XLSX from "xlsx";
import type { EvaParsedSheet, EvaParsedSpreadsheet } from "@/db/schema";
import {
  AttachmentValidationError,
  EVA_MAX_SPREADSHEET_BYTES,
} from "@/eva/attachments/validator";

export const MAX_SPREADSHEET_SHEETS = 5;
export const MAX_SPREADSHEET_ROWS_PER_SHEET = 2000;
export const MAX_SPREADSHEET_COLUMNS = 50;
export const MAX_CELL_STRING_LENGTH = 1000;
export const PREVIEW_ROW_COUNT = 20;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

type SafeCellValue = string | number | boolean | null;

function sanitizeCellValue(val: unknown): SafeCellValue {
  if (val === null || val === undefined) return null;
  if (typeof val === "boolean") return val;
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : null;
  }
  const str = String(val).trim();
  if (str.length > MAX_CELL_STRING_LENGTH) {
    return str.slice(0, MAX_CELL_STRING_LENGTH);
  }
  return str;
}

function sanitizeHeaderName(raw: unknown, colIndex: number): string {
  const clean = String(raw ?? "")
    .trim()
    .slice(0, 120);
  if (!clean || FORBIDDEN_KEYS.has(clean.toLowerCase())) {
    return `column_${colIndex + 1}`;
  }
  return clean;
}

function toSafePlainRow(
  headers: string[],
  rawValues: unknown[]
): Record<string, SafeCellValue> {
  // Build on a null-prototype container first, then copy safe own keys into a plain object
  const protoFree = Object.create(null) as Record<string, SafeCellValue>;
  const limitCols = Math.min(headers.length, MAX_SPREADSHEET_COLUMNS);

  for (let c = 0; c < limitCols; c++) {
    const key = headers[c];
    if (!key || FORBIDDEN_KEYS.has(key) || FORBIDDEN_KEYS.has(key.toLowerCase())) {
      continue;
    }
    protoFree[key] = sanitizeCellValue(rawValues[c]);
  }

  const safeObj: Record<string, SafeCellValue> = {};
  for (const key of Object.keys(protoFree)) {
    if (!FORBIDDEN_KEYS.has(key)) {
      safeObj[key] = protoFree[key];
    }
  }
  return safeObj;
}

/**
 * Hardened Excel (.xlsx/.xls) and CSV parser.
 * Disables formula/HTML/style evaluation and defends against prototype pollution & oversized sheets.
 */
export function parseSpreadsheetBuffer(
  buffer: Buffer,
  fileName = "sheet.xlsx"
): EvaParsedSpreadsheet {
  if (buffer.byteLength > EVA_MAX_SPREADSHEET_BYTES) {
    throw new AttachmentValidationError(
      "FILE_TOO_LARGE",
      `Spreadsheet "${fileName}" exceeds maximum 5 MB limit.`
    );
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: "buffer",
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      sheetRows: MAX_SPREADSHEET_ROWS_PER_SHEET + 2, // 1 header + 2000 data + 1 sentinel for truncation detection
    });
  } catch {
    throw new AttachmentValidationError(
      "SPREADSHEET_PARSE_FAILED",
      `Unable to parse spreadsheet "${fileName}". Ensure it is a valid .xlsx, .xls, or .csv file.`
    );
  }

  const rawSheetNames = (workbook.SheetNames || []).slice(0, MAX_SPREADSHEET_SHEETS);
  const sheets: EvaParsedSheet[] = [];

  for (const sheetName of rawSheetNames) {
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: null,
      blankrows: false,
      raw: true,
    });

    if (!matrix || matrix.length === 0) {
      sheets.push({
        name: sheetName,
        headers: [],
        totalRows: 0,
        truncated: false,
        previewRows: [],
        rows: [],
      });
      continue;
    }

    const rawHeaderRow = Array.isArray(matrix[0]) ? matrix[0] : [];
    const colCount = Math.min(rawHeaderRow.length, MAX_SPREADSHEET_COLUMNS);
    const seenHeaders = new Set<string>();
    const headers: string[] = [];

    for (let i = 0; i < colCount; i++) {
      let h = sanitizeHeaderName(rawHeaderRow[i], i);
      let suffix = 2;
      while (seenHeaders.has(h)) {
        h = `${h}_${suffix}`;
        suffix += 1;
      }
      seenHeaders.add(h);
      headers.push(h);
    }

    const dataRows = matrix.slice(1);
    const truncated = dataRows.length > MAX_SPREADSHEET_ROWS_PER_SHEET;
    const cappedDataRows = dataRows.slice(0, MAX_SPREADSHEET_ROWS_PER_SHEET);

    const safeRows = cappedDataRows.map((rowArr) =>
      toSafePlainRow(headers, Array.isArray(rowArr) ? rowArr : [])
    );

    sheets.push({
      name: sheetName,
      headers,
      totalRows: safeRows.length,
      truncated,
      previewRows: safeRows.slice(0, PREVIEW_ROW_COUNT),
      rows: safeRows,
    });
  }

  return {
    sheetNames: sheets.map((s) => s.name),
    sheets,
  };
}
