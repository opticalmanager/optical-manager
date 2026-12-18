import type { EvaAttachmentCategory } from "@/db/schema";

export const EVA_MAX_FILES_PER_MESSAGE = 5;
export const EVA_MAX_TOTAL_BYTES_PER_MESSAGE = 25 * 1024 * 1024; // 25 MB
export const EVA_MAX_IMAGE_OR_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const EVA_MAX_SPREADSHEET_BYTES = 5 * 1024 * 1024; // 5 MB

const IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

const PDF_MIME_TYPES = new Set(["application/pdf", "application/x-pdf"]);

const SPREADSHEET_MIME_TYPES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
  "application/csv",
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".pdf": "application/pdf",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".csv": "text/csv",
};

export class AttachmentValidationError extends Error {
  public readonly statusCode = 400;
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "AttachmentValidationError";
    this.code = code;
  }
}

export interface ValidatedAttachmentInput {
  fileName: string;
  mimeType: string;
  fileCategory: EvaAttachmentCategory;
  sizeBytes: number;
  buffer: Buffer;
}

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf(".");
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : "";
}

function normalizeMime(rawMime: string | null | undefined, fileName: string): string {
  const clean = (rawMime || "").toLowerCase().split(";")[0].trim();
  const ext = getExtension(fileName);
  if (clean === "image/jpg") return "image/jpeg";
  if (clean === "application/x-pdf") return "application/pdf";
  if (clean === "application/csv") return "text/csv";
  if (
    (!clean || clean === "application/octet-stream" || clean === "binary/octet-stream") &&
    EXTENSION_MIME_MAP[ext]
  ) {
    return EXTENSION_MIME_MAP[ext];
  }
  return clean;
}

function verifyMagicBytes(buffer: Buffer, mimeType: string, fileName: string): void {
  if (buffer.length === 0) {
    throw new AttachmentValidationError(
      "EMPTY_FILE",
      `File "${fileName}" is empty.`
    );
  }

  // Block disguised Windows PE executables ("MZ") or ELF binaries ("\x7fELF")
  if (
    (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) ||
    (buffer.length >= 4 &&
      buffer[0] === 0x7f &&
      buffer[1] === 0x45 &&
      buffer[2] === 0x4c &&
      buffer[3] === 0x46)
  ) {
    throw new AttachmentValidationError(
      "DISALLOWED_BINARY",
      `File "${fileName}" appears to be an executable binary and was rejected.`
    );
  }

  if (mimeType === "image/jpeg") {
    if (buffer.length < 3 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
      throw new AttachmentValidationError(
        "INVALID_MAGIC_BYTES",
        `File "${fileName}" does not match JPEG file signature.`
      );
    }
    return;
  }

  if (mimeType === "image/png") {
    if (
      buffer.length < 4 ||
      buffer[0] !== 0x89 ||
      buffer[1] !== 0x50 ||
      buffer[2] !== 0x4e ||
      buffer[3] !== 0x47
    ) {
      throw new AttachmentValidationError(
        "INVALID_MAGIC_BYTES",
        `File "${fileName}" does not match PNG file signature.`
      );
    }
    return;
  }

  if (mimeType === "image/webp") {
    const riff = buffer.subarray(0, 4).toString("ascii");
    const webp = buffer.subarray(8, 12).toString("ascii");
    if (buffer.length < 12 || riff !== "RIFF" || webp !== "WEBP") {
      throw new AttachmentValidationError(
        "INVALID_MAGIC_BYTES",
        `File "${fileName}" does not match WEBP file signature.`
      );
    }
    return;
  }

  if (mimeType === "image/heic" || mimeType === "image/heif") {
    const box = buffer.subarray(4, 8).toString("ascii");
    if (buffer.length < 12 || box !== "ftyp") {
      throw new AttachmentValidationError(
        "INVALID_MAGIC_BYTES",
        `File "${fileName}" does not match HEIC/HEIF container signature.`
      );
    }
    return;
  }

  if (mimeType === "application/pdf") {
    const header = buffer.subarray(0, 5).toString("ascii");
    if (header !== "%PDF-") {
      throw new AttachmentValidationError(
        "INVALID_MAGIC_BYTES",
        `File "${fileName}" does not match PDF signature (%PDF-).`
      );
    }
    return;
  }

  if (mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new AttachmentValidationError(
        "INVALID_MAGIC_BYTES",
        `File "${fileName}" does not match XLSX (ZIP) signature.`
      );
    }
    return;
  }

  if (mimeType === "application/vnd.ms-excel") {
    const ext = getExtension(fileName);
    if (ext === ".csv") return;
    const isOle2 =
      buffer.length >= 4 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0;
    const isTextCsvOrXml = !buffer.subarray(0, Math.min(buffer.length, 64)).includes(0x00);
    if (!isOle2 && !isTextCsvOrXml) {
      throw new AttachmentValidationError(
        "INVALID_MAGIC_BYTES",
        `File "${fileName}" does not match XLS/CSV file format.`
      );
    }
    return;
  }

  if (mimeType === "text/csv") {
    // Reject binary null bytes in CSV
    if (buffer.subarray(0, Math.min(buffer.length, 512)).includes(0x00)) {
      throw new AttachmentValidationError(
        "INVALID_CSV",
        `CSV file "${fileName}" contains invalid binary null bytes.`
      );
    }
  }
}

export function validateAttachmentFile(input: {
  fileName: string;
  mimeType?: string | null;
  buffer: Buffer;
}): ValidatedAttachmentInput {
  const cleanName = (input.fileName || "attachment").trim().slice(0, 255) || "attachment";
  const normalizedMime = normalizeMime(input.mimeType, cleanName);

  let fileCategory: EvaAttachmentCategory;
  let maxBytes: number;

  if (IMAGE_MIME_TYPES.has(normalizedMime)) {
    fileCategory = "image";
    maxBytes = EVA_MAX_IMAGE_OR_PDF_BYTES;
  } else if (PDF_MIME_TYPES.has(normalizedMime)) {
    fileCategory = "pdf";
    maxBytes = EVA_MAX_IMAGE_OR_PDF_BYTES;
  } else if (SPREADSHEET_MIME_TYPES.has(normalizedMime)) {
    fileCategory = "spreadsheet";
    maxBytes = EVA_MAX_SPREADSHEET_BYTES;
  } else {
    throw new AttachmentValidationError(
      "UNSUPPORTED_FILE_TYPE",
      `Unsupported file type for "${cleanName}". Allowed: JPG, PNG, WEBP, HEIC, PDF (<= 10 MB), XLSX, XLS, CSV (<= 5 MB).`
    );
  }

  const sizeBytes = input.buffer.byteLength;
  if (sizeBytes > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    throw new AttachmentValidationError(
      "FILE_TOO_LARGE",
      `File "${cleanName}" exceeds the ${limitMb} MB limit for ${fileCategory} files.`
    );
  }

  verifyMagicBytes(input.buffer, normalizedMime, cleanName);

  return {
    fileName: cleanName,
    mimeType: normalizedMime,
    fileCategory,
    sizeBytes,
    buffer: input.buffer,
  };
}

export function validateAttachmentBatch(
  files: Array<{ fileName: string; mimeType?: string | null; buffer: Buffer }>
): ValidatedAttachmentInput[] {
  if (files.length === 0) {
    throw new AttachmentValidationError("NO_FILES", "At least one file is required.");
  }
  if (files.length > EVA_MAX_FILES_PER_MESSAGE) {
    throw new AttachmentValidationError(
      "TOO_MANY_FILES",
      `Maximum ${EVA_MAX_FILES_PER_MESSAGE} files allowed per message.`
    );
  }

  let totalBytes = 0;
  const validated: ValidatedAttachmentInput[] = [];
  for (const f of files) {
    const item = validateAttachmentFile(f);
    totalBytes += item.sizeBytes;
    if (totalBytes > EVA_MAX_TOTAL_BYTES_PER_MESSAGE) {
      throw new AttachmentValidationError(
        "TOTAL_PAYLOAD_TOO_LARGE",
        "Total attachment size exceeds 25 MB per message."
      );
    }
    validated.push(item);
  }

  return validated;
}
