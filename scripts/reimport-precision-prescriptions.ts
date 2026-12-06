import fs from "fs";
import path from "path";
import postgres from "postgres";
import {
  sanitizeDecimalInput,
  sanitizeAcuityText,
  sanitizeClinicalMeta,
  isZeroNumericToken,
  type SanitizedClinicalMeta,
} from "../lib/numeric-sanitize";

const PRECISION_ORG_ID = "9bd95aa3-7b91-4ebc-a1ad-89f5b5020fdc";
const DEFAULT_CSV_BASE_DIR =
  "D:\\Downloads\\precision optics data-20261203T182701Z-1-001\\precision optics data";

const BRANCH_DIR_MAP: Array<{ dirName: string; shopNameMatch: string }> = [
  { dirName: "gaur city", shopNameMatch: "gaur" },
  { dirName: "sector 104", shopNameMatch: "104" },
  { dirName: "sector 76", shopNameMatch: "76" },
  { dirName: "spectrum", shopNameMatch: "spectrum" },
];

interface BranchMetrics {
  branch: string;
  shopId: string;
  eyeCsvRows: number;
  clCsvRows: number;
  matchedUpdates: number;
  prunedEmptyPlaceholders: number;
  unmatchedCsvRows: number;
  recoveredPowerTokens: number;
  extractedVisualAcuity: number;
  mappedBaseCadd: number;
  mappedClAdd: number;
  mappedClParams: number;
  reclassifiedNearOnly: number;
  enrichedLensType: number;
  flaggedAmbiguousRows: number;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function readCsvRecords(filePath: string): Array<Record<string, string>> {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const headers = parseCsvLine(lines[0].replace(/^\uFEFF/, "")).map((h) => h.trim());
  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const rec: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      rec[headers[j]] = (cols[j] ?? "").trim();
    }
    rows.push(rec);
  }
  return rows;
}

function parseOrderLensMap(dirPath: string): Map<string, string> {
  const orderRows = readCsvRecords(path.join(dirPath, "tblLOrderDetails.csv"));
  const lensMap = new Map<string, string>();
  const rank: Record<string, number> = {
    "Progressive": 3,
    "Bifocal": 2,
    "Single Vision": 1,
  };

  for (const r of orderRows) {
    const orderNo = (r.BookingNo || "").trim();
    const lensText = (r.Lens || "").toUpperCase();
    if (!orderNo || !lensText) continue;

    let detected: string | null = null;
    if (/PROG|PAL\b|VARILUX|MULTIFOCAL|PROGRESSIVE/.test(lensText)) {
      detected = "Progressive";
    } else if (/BIFOCAL|\bFT\b|KRYPTOK|\bKT\b|D-BIFOCAL/.test(lensText)) {
      detected = "Bifocal";
    } else if (/\bSV\b|\bFSV\b|SINGLE VISION/.test(lensText)) {
      detected = "Single Vision";
    }

    if (detected) {
      const existing = lensMap.get(orderNo);
      if (!existing || (rank[detected] || 0) > (rank[existing] || 0)) {
        lensMap.set(orderNo, detected);
      }
    }
  }
  return lensMap;
}

function cleanZeroOrParseDecimal(
  raw: string,
  fieldName: string,
  anomalies: string[],
  opts: { min: number; max: number; scale?: number; stripWhole?: boolean; allowExplicitZero?: boolean }
): { value: string | null; recovered: boolean } {
  const trimmed = (raw || "").trim();
  if (!trimmed || isZeroNumericToken(trimmed)) {
    return { value: null, recovered: false };
  }

  const strict = sanitizeDecimalInput(trimmed, {
    min: opts.min,
    max: opts.max,
    scale: opts.scale ?? 2,
    stripDecimalsIfWhole: opts.stripWhole ?? false,
    treatPlanoAsZero: true,
    recoverOpticalTypos: false,
    fallback: null,
  });

  if (strict !== null) {
    if (!opts.allowExplicitZero && isZeroNumericToken(strict)) {
      return { value: null, recovered: false };
    }
    return { value: strict, recovered: false };
  }

  const recoveredVal = sanitizeDecimalInput(trimmed, {
    min: opts.min,
    max: opts.max,
    scale: opts.scale ?? 2,
    stripDecimalsIfWhole: opts.stripWhole ?? false,
    treatPlanoAsZero: true,
    recoverOpticalTypos: true,
    fallback: null,
  });

  if (recoveredVal !== null) {
    if (!opts.allowExplicitZero && isZeroNumericToken(recoveredVal)) {
      return { value: null, recovered: true };
    }
    return { value: recoveredVal, recovered: true };
  }

  // Genuine unrecoverable/contradictory legacy token — never guess, log anomaly explicitly
  anomalies.push(`${fieldName}:${trimmed}`);
  return { value: null, recovered: false };
}

function parseEyeBaseField(raw: string): { acuity: string | null; cadd: string | null; rawBase: string | null } {
  const trimmed = (raw || "").trim();
  if (!trimmed || isZeroNumericToken(trimmed)) {
    return { acuity: null, cadd: null, rawBase: null };
  }

  // Diopter addition stored inside R_BASE/L_BASE (e.g. "+1.00", "+1.75", "+2.50")
  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
    const numStr = sanitizeDecimalInput(trimmed, {
      min: -20,
      max: 20,
      scale: 2,
      recoverOpticalTypos: true,
      fallback: null,
    });
    if (numStr && !isZeroNumericToken(numStr)) {
      const n = Number(numStr);
      const formatted = `${n > 0 ? "+" : ""}${numStr}`;
      return { acuity: null, cadd: formatted, rawBase: formatted };
    }
  }

  const acuity = sanitizeAcuityText(trimmed);
  if (acuity) {
    return { acuity, cadd: null, rawBase: acuity };
  }
  return { acuity: null, cadd: null, rawBase: trimmed };
}

function parseClVaField(raw: string): { add: string | null; acuity: string | null; tier: string | null } {
  const trimmed = (raw || "").trim();
  if (!trimmed || isZeroNumericToken(trimmed)) {
    return { add: null, acuity: null, tier: null };
  }
  const upper = trimmed.toUpperCase();
  if (upper === "HIGH" || upper === "LOW" || upper === "MED" || upper === "MEDIUM") {
    return { add: null, acuity: null, tier: upper };
  }
  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
    const numStr = sanitizeDecimalInput(trimmed, {
      min: 0.25,
      max: 6,
      scale: 2,
      recoverOpticalTypos: true,
      fallback: null,
    });
    if (numStr) {
      return { add: numStr, acuity: null, tier: null };
    }
  }
  return { add: null, acuity: sanitizeAcuityText(trimmed), tier: null };
}

interface CleanUpdateRow {
  id: string;
  prescriptionType: "DISTANCE" | "NEAR";
  rxCategory: string;
  rightSphere: string | null;
  rightCylinder: string | null;
  rightAxis: string | null;
  rightAdd: string | null;
  rightNv: string | null;
  caddRight: string | null;
  leftSphere: string | null;
  leftCylinder: string | null;
  leftAxis: string | null;
  leftAdd: string | null;
  leftNv: string | null;
  caddLeft: string | null;
  pdRight: string | null;
  pdLeft: string | null;
  pd: string | null;
  lensType: string | null;
  notes: string | null;
  clinicalMeta: SanitizedClinicalMeta | null;
}

function isRowClinicallyEmpty(u: CleanUpdateRow): boolean {
  const hasScalar = Boolean(
    !isZeroNumericToken(u.rightSphere) ||
      !isZeroNumericToken(u.leftSphere) ||
      !isZeroNumericToken(u.rightCylinder) ||
      !isZeroNumericToken(u.leftCylinder) ||
      !isZeroNumericToken(u.rightAxis) ||
      !isZeroNumericToken(u.leftAxis) ||
      !isZeroNumericToken(u.rightAdd) ||
      !isZeroNumericToken(u.leftAdd) ||
      u.rightNv ||
      u.leftNv ||
      u.caddRight ||
      u.caddLeft ||
      !isZeroNumericToken(u.pdRight) ||
      !isZeroNumericToken(u.pdLeft)
  );
  if (hasScalar) return false;

  const cl = u.clinicalMeta?.cl;
  const specs = u.clinicalMeta?.specs;
  const hasMeta = Boolean(
    cl?.rightBc ||
      cl?.leftBc ||
      cl?.rightDia ||
      cl?.leftDia ||
      cl?.rightKrdv ||
      cl?.leftKrdv ||
      cl?.rightKrdh ||
      cl?.leftKrdh ||
      cl?.addTier ||
      specs?.rightBase ||
      specs?.leftBase ||
      specs?.rightPrism ||
      specs?.leftPrism ||
      (u.clinicalMeta?.rawAnomalies && u.clinicalMeta.rawAnomalies.length > 0)
  );
  return !hasMeta;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isApply = args.has("--apply");
  const keepPlaceholders = args.has("--keep-empty");
  const csvBase = process.env.PRECISION_CSV_DIR || DEFAULT_CSV_BASE_DIR;

  const connStr = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!connStr) {
    throw new Error("Missing DIRECT_DATABASE_URL or DATABASE_URL in environment.");
  }

  const sql = postgres(connStr, { max: 3 });

  try {
    console.log(
      `\n=== Precision Optics Prescription Re-Ingestion (${isApply ? "LIVE APPLY" : "DRY-RUN"}) ===`
    );
    console.log(`Organization: ${PRECISION_ORG_ID}`);
    console.log(`CSV Root: ${csvBase}`);
    console.log(`All-Zero Empty Placeholders: ${keepPlaceholders ? "KEEP" : "PRUNE (unreferenced)"}\n`);

    const orgShops = await sql<{ id: string; name: string }[]>`
      SELECT id, name FROM shops WHERE organization_id = ${PRECISION_ORG_ID}
    `;

    const allMetrics: BranchMetrics[] = [];

    for (const branchSpec of BRANCH_DIR_MAP) {
      const matchedShop = orgShops.find((s) =>
        s.name.toLowerCase().includes(branchSpec.shopNameMatch)
      );
      if (!matchedShop) {
        console.warn(`[WARN] No shop matched "${branchSpec.shopNameMatch}", skipping.`);
        continue;
      }

      const branchDir = path.join(csvBase, branchSpec.dirName);
      const eyeRows = readCsvRecords(path.join(branchDir, "EYE_PRESCRIPTION.csv"));
      const clRows = readCsvRecords(path.join(branchDir, "CUSTOMER_CL_DETAILS.csv"));
      const orderLensMap = parseOrderLensMap(branchDir);

      // Load existing prescriptions for this branch shop
      const dbRows = await sql<
        Array<{
          id: string;
          rx_number: string | null;
          rx_category: string;
          prescription_type: string;
          notes: string | null;
        }>
      >`
        SELECT id, rx_number, rx_category, prescription_type, notes
        FROM prescriptions
        WHERE organization_id = ${PRECISION_ORG_ID}
          AND shop_id = ${matchedShop.id}
      `;

      const specsLookup = new Map<string, string>();
      const clLookup = new Map<string, string>();
      for (const row of dbRows) {
        const key = (row.rx_number || "").trim();
        if (!key) continue;
        if (row.rx_category === "CONTACT_LENS") {
          if (!clLookup.has(key)) clLookup.set(key, row.id);
        } else {
          if (!specsLookup.has(key)) specsLookup.set(key, row.id);
        }
      }

      const metrics: BranchMetrics = {
        branch: `${branchSpec.dirName} (${matchedShop.name})`,
        shopId: matchedShop.id,
        eyeCsvRows: eyeRows.length,
        clCsvRows: clRows.length,
        matchedUpdates: 0,
        prunedEmptyPlaceholders: 0,
        unmatchedCsvRows: 0,
        recoveredPowerTokens: 0,
        extractedVisualAcuity: 0,
        mappedBaseCadd: 0,
        mappedClAdd: 0,
        mappedClParams: 0,
        reclassifiedNearOnly: 0,
        enrichedLensType: 0,
        flaggedAmbiguousRows: 0,
      };

      const updates: CleanUpdateRow[] = [];
      const deleteIds: string[] = [];

      // 1. Process EYE_PRESCRIPTION.csv
      for (const r of eyeRows) {
        const orderNo = (r.ORDER_NO || "").trim();
        const dbId = orderNo ? specsLookup.get(orderNo) : undefined;
        if (!dbId) {
          metrics.unmatchedCsvRows++;
          continue;
        }

        const anomalies: string[] = [];
        const rSph = cleanZeroOrParseDecimal(r.R_SPHL, "R_SPHL", anomalies, { min: -999.99, max: 999.99, allowExplicitZero: true });
        const rCyl = cleanZeroOrParseDecimal(r.R_CYL, "R_CYL", anomalies, { min: -999.99, max: 999.99 });
        const rAxis = cleanZeroOrParseDecimal(r.R_AXIS, "R_AXIS", anomalies, { min: 1, max: 360, scale: 1, stripWhole: true });
        const rAdd = cleanZeroOrParseDecimal(r.R_ADDN, "R_ADDN", anomalies, { min: -99.99, max: 99.99 });
        const rPd = cleanZeroOrParseDecimal(r.R_PD, "R_PD", anomalies, { min: 10, max: 99.9, scale: 1, stripWhole: true });

        const lSph = cleanZeroOrParseDecimal(r.L_SPHL, "L_SPHL", anomalies, { min: -999.99, max: 999.99, allowExplicitZero: true });
        const lCyl = cleanZeroOrParseDecimal(r.L_CYL, "L_CYL", anomalies, { min: -999.99, max: 999.99 });
        const lAxis = cleanZeroOrParseDecimal(r.L_AXIS, "L_AXIS", anomalies, { min: 1, max: 360, scale: 1, stripWhole: true });
        const lAdd = cleanZeroOrParseDecimal(r.L_ADDN, "L_ADDN", anomalies, { min: -99.99, max: 99.99 });
        const lPd = cleanZeroOrParseDecimal(r.L_PD, "L_PD", anomalies, { min: 10, max: 99.9, scale: 1, stripWhole: true });

        metrics.recoveredPowerTokens +=
          Number(rSph.recovered) +
          Number(rCyl.recovered) +
          Number(rAxis.recovered) +
          Number(rAdd.recovered) +
          Number(lSph.recovered) +
          Number(lCyl.recovered) +
          Number(lAxis.recovered) +
          Number(lAdd.recovered);

        const rBase = parseEyeBaseField(r.R_BASE);
        const lBase = parseEyeBaseField(r.L_BASE);
        const rPrism = !isZeroNumericToken(r.R_PRISM) ? (r.R_PRISM || "").trim() : null;
        const lPrism = !isZeroNumericToken(r.L_PRISM) ? (r.L_PRISM || "").trim() : null;

        if (rBase.acuity || lBase.acuity) metrics.extractedVisualAcuity++;
        if (rBase.cadd || lBase.cadd) metrics.mappedBaseCadd++;
        if (anomalies.length > 0) metrics.flaggedAmbiguousRows++;

        // Near-only reclassification when distance spheres & cylinders are empty/zero and ADD is populated
        const noDistPower =
          isZeroNumericToken(rSph.value) &&
          isZeroNumericToken(lSph.value) &&
          !rCyl.value &&
          !lCyl.value &&
          anomalies.length === 0;
        const hasAnyAdd = Boolean(rAdd.value || lAdd.value);
        const isNearOnly = noDistPower && hasAnyAdd;
        if (isNearOnly) metrics.reclassifiedNearOnly++;

        const matchedLens = orderLensMap.get(orderNo) || null;
        if (matchedLens) metrics.enrichedLensType++;

        // Preserve Plano "0.00" sphere only if secondary power exists on that eye
        const rSphFinal = !isZeroNumericToken(rSph.value)
          ? rSph.value
          : rCyl.value || rAdd.value || rBase.acuity || rBase.cadd
          ? rSph.value
          : null;
        const lSphFinal = !isZeroNumericToken(lSph.value)
          ? lSph.value
          : lCyl.value || lAdd.value || lBase.acuity || lBase.cadd
          ? lSph.value
          : null;

        let combinedPd: string | null = null;
        if (rPd.value && lPd.value) {
          const sum = Number(rPd.value) + Number(lPd.value);
          if (!Number.isNaN(sum) && sum > 0 && sum < 120) {
            combinedPd = Number.isInteger(sum) ? String(sum) : sum.toFixed(1);
          }
        }

        const cleanMeta = sanitizeClinicalMeta({
          specs: {
            rightBase: rBase.rawBase,
            leftBase: lBase.rawBase,
            rightPrism: rPrism,
            leftPrism: lPrism,
          },
          sourceOrderNo: orderNo || null,
          rawPresNo: r.PRESCRIPTION_NO || null,
          rawAnomalies: anomalies.length > 0 ? anomalies : null,
        }) as SanitizedClinicalMeta | null;

        const u: CleanUpdateRow = {
          id: dbId,
          prescriptionType: isNearOnly ? "NEAR" : "DISTANCE",
          rxCategory: isNearOnly ? "NEAR" : "SPECTACLES",
          rightSphere: rSphFinal,
          rightCylinder: rCyl.value,
          rightAxis: rAxis.value,
          rightAdd: rAdd.value,
          rightNv: rBase.acuity,
          caddRight: rBase.cadd,
          leftSphere: lSphFinal,
          leftCylinder: lCyl.value,
          leftAxis: lAxis.value,
          leftAdd: lAdd.value,
          leftNv: lBase.acuity,
          caddLeft: lBase.cadd,
          pdRight: rPd.value,
          pdLeft: lPd.value,
          pd: combinedPd,
          lensType: matchedLens,
          notes: anomalies.length > 0 ? `Legacy CSV anomaly: ${anomalies.join(", ")}` : null,
          clinicalMeta: cleanMeta,
        };

        if (!keepPlaceholders && isRowClinicallyEmpty(u)) {
          deleteIds.push(dbId);
          metrics.prunedEmptyPlaceholders++;
        } else {
          updates.push(u);
          metrics.matchedUpdates++;
        }
      }

      // 2. Process CUSTOMER_CL_DETAILS.csv
      for (const r of clRows) {
        const orderNo = (r.ORDER_NO || "").trim();
        const dbId = orderNo ? clLookup.get(orderNo) : undefined;
        if (!dbId) {
          metrics.unmatchedCsvRows++;
          continue;
        }

        const anomalies: string[] = [];
        const rSph = cleanZeroOrParseDecimal(r["R_POWER/SPH"], "CL_R_SPH", anomalies, { min: -999.99, max: 999.99, allowExplicitZero: true });
        const rCyl = cleanZeroOrParseDecimal(r["R_POWER/CYL"], "CL_R_CYL", anomalies, { min: -999.99, max: 999.99 });
        const rAxis = cleanZeroOrParseDecimal(r.R_AXIS, "CL_R_AXIS", anomalies, { min: 1, max: 360, scale: 1, stripWhole: true });

        const lSph = cleanZeroOrParseDecimal(r["L_POWER/SPH"], "CL_L_SPH", anomalies, { min: -999.99, max: 999.99, allowExplicitZero: true });
        const lCyl = cleanZeroOrParseDecimal(r["L_POWER/CYL"], "CL_L_CYL", anomalies, { min: -999.99, max: 999.99 });
        const lAxis = cleanZeroOrParseDecimal(r.L_AXIS, "CL_L_AXIS", anomalies, { min: 1, max: 360, scale: 1, stripWhole: true });

        metrics.recoveredPowerTokens +=
          Number(rSph.recovered) +
          Number(rCyl.recovered) +
          Number(rAxis.recovered) +
          Number(lSph.recovered) +
          Number(lCyl.recovered) +
          Number(lAxis.recovered);

        const rVa = parseClVaField(r.R_VA);
        const lVa = parseClVaField(r.L_VA);
        if (rVa.add || lVa.add || rVa.tier || lVa.tier) metrics.mappedClAdd++;
        if (anomalies.length > 0) metrics.flaggedAmbiguousRows++;

        const cleanMeta = sanitizeClinicalMeta({
          cl: {
            rightBc: r.R_BC,
            leftBc: r.L_BC,
            rightDia: r.R_DIA,
            leftDia: r.L_DIA,
            rightKrdv: r.R_KRDV,
            leftKrdv: r.L_KRDV,
            rightKrdh: r.R_KRDH,
            leftKrdh: r.L_KRDH,
            addTier: rVa.tier || lVa.tier || null,
          },
          sourceOrderNo: orderNo || null,
          rawAnomalies: anomalies.length > 0 ? anomalies : null,
        }) as SanitizedClinicalMeta | null;

        if (
          cleanMeta?.cl &&
          (cleanMeta.cl.rightBc ||
            cleanMeta.cl.leftBc ||
            cleanMeta.cl.rightDia ||
            cleanMeta.cl.leftDia ||
            cleanMeta.cl.rightKrdv ||
            cleanMeta.cl.leftKrdv ||
            cleanMeta.cl.rightKrdh ||
            cleanMeta.cl.leftKrdh)
        ) {
          metrics.mappedClParams++;
        }

        const rSphFinal = !isZeroNumericToken(rSph.value)
          ? rSph.value
          : rCyl.value || rVa.add || rVa.acuity || cleanMeta?.cl
          ? rSph.value
          : null;
        const lSphFinal = !isZeroNumericToken(lSph.value)
          ? lSph.value
          : lCyl.value || lVa.add || lVa.acuity || cleanMeta?.cl
          ? lSph.value
          : null;

        const u: CleanUpdateRow = {
          id: dbId,
          prescriptionType: "DISTANCE",
          rxCategory: "CONTACT_LENS",
          rightSphere: rSphFinal,
          rightCylinder: rCyl.value,
          rightAxis: rAxis.value,
          rightAdd: rVa.add,
          rightNv: rVa.acuity,
          caddRight: rVa.tier,
          leftSphere: lSphFinal,
          leftCylinder: lCyl.value,
          leftAxis: lAxis.value,
          leftAdd: lVa.add,
          leftNv: lVa.acuity,
          caddLeft: lVa.tier,
          pdRight: null,
          pdLeft: null,
          pd: null,
          lensType: "Contact Lens",
          notes: anomalies.length > 0 ? `Legacy CSV anomaly: ${anomalies.join(", ")}` : null,
          clinicalMeta: cleanMeta,
        };

        if (!keepPlaceholders && isRowClinicallyEmpty(u)) {
          deleteIds.push(dbId);
          metrics.prunedEmptyPlaceholders++;
        } else {
          updates.push(u);
          metrics.matchedUpdates++;
        }
      }

      allMetrics.push(metrics);

      if (isApply) {
        const CHUNK_SIZE = 500;
        await sql.begin(async (tx: any) => {
          for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
            const chunk = updates.slice(i, i + CHUNK_SIZE);
            await tx.unsafe(
              `
              UPDATE prescriptions AS p
              SET
                prescription_type = v.prescription_type::prescription_type,
                rx_category = v.rx_category,
                right_sphere = v.right_sphere::decimal(5,2),
                right_cylinder = v.right_cylinder::decimal(5,2),
                right_axis = v.right_axis::decimal(5,1),
                right_add = v.right_add::decimal(4,2),
                right_nv = v.right_nv,
                cadd_right = v.cadd_right,
                left_sphere = v.left_sphere::decimal(5,2),
                left_cylinder = v.left_cylinder::decimal(5,2),
                left_axis = v.left_axis::decimal(5,1),
                left_add = v.left_add::decimal(4,2),
                left_nv = v.left_nv,
                cadd_left = v.cadd_left,
                pd_right = v.pd_right::decimal(4,1),
                pd_left = v.pd_left::decimal(4,1),
                pd = v.pd::decimal(4,1),
                lens_type = v.lens_type,
                notes = v.notes,
                clinical_meta = v.clinical_meta::jsonb,
                updated_at = NOW()
              FROM jsonb_to_recordset($1::text::jsonb) AS v(
                id uuid,
                prescription_type text,
                rx_category text,
                right_sphere text,
                right_cylinder text,
                right_axis text,
                right_add text,
                right_nv text,
                cadd_right text,
                left_sphere text,
                left_cylinder text,
                left_axis text,
                left_add text,
                left_nv text,
                cadd_left text,
                pd_right text,
                pd_left text,
                pd text,
                lens_type text,
                notes text,
                clinical_meta jsonb
              )
              WHERE p.id = v.id AND p.organization_id = $2::uuid
              `,
              [
                JSON.stringify(
                  chunk.map((c) => ({
                    id: c.id,
                    prescription_type: c.prescriptionType,
                    rx_category: c.rxCategory,
                    right_sphere: c.rightSphere,
                    right_cylinder: c.rightCylinder,
                    right_axis: c.rightAxis,
                    right_add: c.rightAdd,
                    right_nv: c.rightNv,
                    cadd_right: c.caddRight,
                    left_sphere: c.leftSphere,
                    left_cylinder: c.leftCylinder,
                    left_axis: c.leftAxis,
                    left_add: c.leftAdd,
                    left_nv: c.leftNv,
                    cadd_left: c.caddLeft,
                    pd_right: c.pdRight,
                    pd_left: c.pdLeft,
                    pd: c.pd,
                    lens_type: c.lensType,
                    notes: c.notes,
                    clinical_meta: c.clinicalMeta,
                  }))
                ),
                PRECISION_ORG_ID,
              ]
            );
          }

          if (deleteIds.length > 0) {
            for (let i = 0; i < deleteIds.length; i += 2000) {
              const delChunk = deleteIds.slice(i, i + 2000);
              await tx`
                DELETE FROM prescriptions
                WHERE organization_id = ${PRECISION_ORG_ID}
                  AND id = ANY(${delChunk}::uuid[])
              `;
            }
          }
        });
      }
    }

    console.table(allMetrics);

    const totals = allMetrics.reduce(
      (acc, m) => ({
        eyeCsvRows: acc.eyeCsvRows + m.eyeCsvRows,
        clCsvRows: acc.clCsvRows + m.clCsvRows,
        matchedUpdates: acc.matchedUpdates + m.matchedUpdates,
        prunedEmptyPlaceholders: acc.prunedEmptyPlaceholders + m.prunedEmptyPlaceholders,
        unmatchedCsvRows: acc.unmatchedCsvRows + m.unmatchedCsvRows,
        recoveredPowerTokens: acc.recoveredPowerTokens + m.recoveredPowerTokens,
        extractedVisualAcuity: acc.extractedVisualAcuity + m.extractedVisualAcuity,
        mappedBaseCadd: acc.mappedBaseCadd + m.mappedBaseCadd,
        mappedClAdd: acc.mappedClAdd + m.mappedClAdd,
        mappedClParams: acc.mappedClParams + m.mappedClParams,
        reclassifiedNearOnly: acc.reclassifiedNearOnly + m.reclassifiedNearOnly,
        enrichedLensType: acc.enrichedLensType + m.enrichedLensType,
        flaggedAmbiguousRows: acc.flaggedAmbiguousRows + m.flaggedAmbiguousRows,
      }),
      {
        eyeCsvRows: 0,
        clCsvRows: 0,
        matchedUpdates: 0,
        prunedEmptyPlaceholders: 0,
        unmatchedCsvRows: 0,
        recoveredPowerTokens: 0,
        extractedVisualAcuity: 0,
        mappedBaseCadd: 0,
        mappedClAdd: 0,
        mappedClParams: 0,
        reclassifiedNearOnly: 0,
        enrichedLensType: 0,
        flaggedAmbiguousRows: 0,
      }
    );

    console.log("\nTotal Summary:", totals);
    console.log(
      isApply
        ? "\nLive database update committed successfully."
        : "\nDry-run complete (zero database mutations). Re-run with --apply to commit."
    );
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error("[reimport-precision-prescriptions] Failed:", err);
  process.exit(1);
});
