import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { and, eq } from "drizzle-orm";
import { db } from "../../lib/drizzle";
import { evaAttachments, profiles } from "../../db/schema";
import {
  AttachmentValidationError,
  EVA_MAX_IMAGE_OR_PDF_BYTES,
  EVA_MAX_SPREADSHEET_BYTES,
  validateAttachmentBatch,
  validateAttachmentFile,
} from "../attachments/validator";
import {
  MAX_SPREADSHEET_ROWS_PER_SHEET,
  parseSpreadsheetBuffer,
} from "../attachments/spreadsheetParser";
import {
  createAttachment,
  getAttachmentsByIds,
  purgeExpiredAttachmentBlobs,
} from "../repositories/evaAttachments";

const DEMO_VISION_CARE_ORG_ID = "737709a3-6a37-48a0-84de-3dc1c043dc7a";
const FOREIGN_ORG_ID = "99999999-9999-4999-8999-999999999999";

let demoOwnerId = "";
const createdAttachmentIds: string[] = [];

before(async () => {
  const [owner] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.role, "OWNER"),
        eq(profiles.organizationId, DEMO_VISION_CARE_ORG_ID)
      )
    )
    .limit(1);
  assert.ok(owner?.id, "Vision care optics OWNER profile is required");
  demoOwnerId = owner.id;
});

after(async () => {
  for (const id of createdAttachmentIds) {
    await db.delete(evaAttachments).where(eq(evaAttachments.id, id));
  }
});

test("1. Validates valid JPEG, PNG, PDF, CSV, and XLSX files with magic bytes", () => {
  const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const jpegRes = validateAttachmentFile({
    fileName: "bill.jpg",
    mimeType: "image/jpeg",
    buffer: jpegBuf,
  });
  assert.equal(jpegRes.fileCategory, "image");
  assert.equal(jpegRes.mimeType, "image/jpeg");

  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pngRes = validateAttachmentFile({
    fileName: "scan.png",
    mimeType: "image/png",
    buffer: pngBuf,
  });
  assert.equal(pngRes.fileCategory, "image");

  const pdfBuf = Buffer.from("%PDF-1.7\n1 0 obj\n", "utf8");
  const pdfRes = validateAttachmentFile({
    fileName: "invoice.pdf",
    mimeType: "application/pdf",
    buffer: pdfBuf,
  });
  assert.equal(pdfRes.fileCategory, "pdf");

  const csvBuf = Buffer.from("sku,qty,price\nFR001,2,1500\n", "utf8");
  const csvRes = validateAttachmentFile({
    fileName: "stock.csv",
    mimeType: "text/csv",
    buffer: csvBuf,
  });
  assert.equal(csvRes.fileCategory, "spreadsheet");

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([["Brand", "Qty"], ["Ray-Ban", 5]]);
  XLSX.utils.book_append_sheet(wb, ws, "Frames");
  const xlsxBuf = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
  const xlsxRes = validateAttachmentFile({
    fileName: "frames.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: xlsxBuf,
  });
  assert.equal(xlsxRes.fileCategory, "spreadsheet");
});

test("2. Rejects unsupported MIME types, disguised executables, and oversized files", () => {
  // Executable disguised as .jpg ("MZ" header)
  assert.throws(
    () =>
      validateAttachmentFile({
        fileName: "payload.jpg",
        mimeType: "image/jpeg",
        buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
      }),
    (err: unknown) =>
      err instanceof AttachmentValidationError && err.code === "DISALLOWED_BINARY"
  );

  // Unsupported extension/mime
  assert.throws(
    () =>
      validateAttachmentFile({
        fileName: "script.exe",
        mimeType: "application/x-msdownload",
        buffer: Buffer.from("hello"),
      }),
    (err: unknown) =>
      err instanceof AttachmentValidationError && err.code === "UNSUPPORTED_FILE_TYPE"
  );

  // Oversized PDF (> 10 MB)
  const hugePdf = Buffer.alloc(EVA_MAX_IMAGE_OR_PDF_BYTES + 10);
  hugePdf.write("%PDF-1.4", 0, "ascii");
  assert.throws(
    () =>
      validateAttachmentFile({
        fileName: "huge.pdf",
        mimeType: "application/pdf",
        buffer: hugePdf,
      }),
    (err: unknown) =>
      err instanceof AttachmentValidationError && err.code === "FILE_TOO_LARGE"
  );

  // Oversized CSV (> 5 MB)
  const hugeCsv = Buffer.alloc(EVA_MAX_SPREADSHEET_BYTES + 10, 0x41);
  assert.throws(
    () =>
      validateAttachmentFile({
        fileName: "huge.csv",
        mimeType: "text/csv",
        buffer: hugeCsv,
      }),
    (err: unknown) =>
      err instanceof AttachmentValidationError && err.code === "FILE_TOO_LARGE"
  );

  // > 5 files per batch
  const tinyPdf = Buffer.from("%PDF-1.4\n", "ascii");
  assert.throws(
    () =>
      validateAttachmentBatch(
        Array.from({ length: 6 }, (_, i) => ({
          fileName: `doc${i}.pdf`,
          mimeType: "application/pdf",
          buffer: tinyPdf,
        }))
      ),
    (err: unknown) =>
      err instanceof AttachmentValidationError && err.code === "TOO_MANY_FILES"
  );
});

test("3. Hardened spreadsheet parser strips __proto__/constructor keys and truncates > 2000 rows", () => {
  const rows: Array<Array<string | number>> = [
    ["__proto__", "constructor", "Brand", "Qty"],
  ];
  for (let i = 1; i <= 2050; i++) {
    rows.push(["polluted", "bad", `Brand-${i}`, i]);
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "LargeSheet");
  const xlsxBuf = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));

  const parsed = parseSpreadsheetBuffer(xlsxBuf, "large.xlsx");
  assert.equal(parsed.sheetNames[0], "LargeSheet");
  const sheet = parsed.sheets[0];
  assert.equal(sheet.truncated, true);
  assert.equal(sheet.totalRows, MAX_SPREADSHEET_ROWS_PER_SHEET);
  assert.equal(sheet.rows.length, MAX_SPREADSHEET_ROWS_PER_SHEET);
  assert.equal(sheet.previewRows.length, 20);

  // Forbidden keys must be replaced in headers and never present on row objects
  assert.equal(sheet.headers.includes("__proto__"), false);
  assert.equal(sheet.headers.includes("constructor"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(sheet.rows[0], "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(sheet.rows[0], "constructor"), false);
  assert.equal(sheet.rows[0].Brand, "Brand-1");
});

test("4. evaAttachments repository enforces strict cross-org anti-IDOR and purges expired blobs", async () => {
  const created = await createAttachment({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    fileName: "demo-bill.pdf",
    mimeType: "application/pdf",
    fileCategory: "pdf",
    sizeBytes: 128,
    ephemeralBase64: Buffer.from("%PDF-1.7\n").toString("base64"),
    expiresAt: new Date(Date.now() - 10_000), // already expired
  });
  createdAttachmentIds.push(created.id);

  // Foreign org lookup must return 0 rows
  const foreignLookup = await getAttachmentsByIds({
    organizationId: FOREIGN_ORG_ID,
    ownerUserId: demoOwnerId,
    attachmentIds: [created.id],
  });
  assert.equal(foreignLookup.length, 0);

  // Owner lookup succeeds
  const ownLookup = await getAttachmentsByIds({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    attachmentIds: [created.id],
  });
  assert.equal(ownLookup.length, 1);
  assert.ok(ownLookup[0].ephemeralBase64);

  // Purge clears ephemeral_base64 while preserving metadata
  const purgedCount = await purgeExpiredAttachmentBlobs({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
  });
  assert.ok(purgedCount >= 1);

  const afterPurge = await getAttachmentsByIds({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: demoOwnerId,
    attachmentIds: [created.id],
  });
  assert.equal(afterPurge[0].ephemeralBase64, null);
  assert.equal(afterPurge[0].fileName, "demo-bill.pdf");
});
