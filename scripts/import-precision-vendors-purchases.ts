import fs from "fs";
import path from "path";
import postgres from "postgres";
import {
  parseDrishtiVendorRow,
  canonicalizeVendorMatchKey,
  resolveVendorCategoryFromItems,
  normalizeVendorPhone,
  calculatePurchaseOrderTotals,
  reconstructDrishtiPurchaseLine,
  GSTIN_FORMAT_REGEX,
} from "../lib/vendor-purchase-helpers";
import { extractGSTINMetadata } from "../utils/gstin";

const PRECISION_ORG_ID = "9bd95aa3-7b91-4ebc-a1ad-89f5b5020fdc";
const DEFAULT_CSV_BASE_DIR =
  "D:\\Downloads\\precision optics data-20261203T182701Z-1-001\\precision optics data";

const BRANCH_DIR_MAP: Array<{ dirName: string; shopNameMatch: string }> = [
  { dirName: "gaur city", shopNameMatch: "gaur" },
  { dirName: "sector 104", shopNameMatch: "104" },
  { dirName: "sector 76", shopNameMatch: "76" },
  { dirName: "spectrum", shopNameMatch: "spectrum" },
];

const NON_VENDOR_INVENTORY_TOKENS = new Set([
  "",
  "-",
  "V",
  "CASH",
  "OLD STOCK",
  "OLD STOCK MAHADEV",
  "P2026-2027/ZB2B0",
]);

/**
 * RFC-4180 multi-line CSV parser to handle quoted multiline street addresses in Drishti exports.
 */
function readCsvMultiline(filePath: string): Array<Record<string, string>> {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const records: string[][] = [];
  let cur = "";
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      if (inQuotes && raw[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      row.push(cur);
      cur = "";
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && raw[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((c) => c.trim().length > 0)) records.push(row);
      row = [];
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    if (row.some((c) => c.trim().length > 0)) records.push(row);
  }
  if (records.length === 0) return [];
  const headers = records[0].map((h) => h.replace(/^\uFEFF/, "").trim());
  return records.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = (cols[j] ?? "").trim();
    }
    return obj;
  });
}

function normalizeDrishtiDate(raw?: string | null): string | null {
  const s = (raw || "").trim();
  if (!s || s === "-") return null;
  const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const dmyMatch = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  return null;
}

function normalizeSystemCategory(rawItem?: string | null): string {
  const u = (rawItem || "").toUpperCase().trim();
  if (u.includes("SUNGLASS")) return "SUNGLASSES";
  if (u.includes("CONTACT") || u === "CL") return "CONTACT_LENS";
  if (u.includes("LENS") || u === "L") return "LENS";
  if (u.includes("SOL")) return "SOLUTION";
  if (u.includes("FRAME")) return "FRAME";
  if (
    u.includes("ANTI FOG") ||
    u.includes("WIPES") ||
    u.includes("FITTING") ||
    u.includes("TINT") ||
    u.includes("MISC") ||
    u.startsWith("ACE")
  ) {
    return "ACCESSORY";
  }
  return "FRAME";
}

function getDefaultHsnForCategory(cat: string): string {
  if (cat === "LENS" || cat === "CONTACT_LENS") return "9001";
  if (cat === "SUNGLASSES") return "9004";
  return "9003";
}

interface ConsolidatedVendor {
  id?: string;
  primaryShopId: string;
  name: string;
  matchKey: string;
  gstin: string | null;
  panNumber: string | null;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  taxPreference: "CGST_SGST" | "IGST";
  category: string;
  itemLabels: Set<string>;
  aliases: Set<string>;
  legacyExternalIds: Record<string, string>;
  notesSet: Set<string>;
  branchLatestClosingBalance: Map<string, number>; // shopId -> closing balance
}

async function main() {
  const isApply = process.argv.includes("--apply");
  const baseDirArg = process.argv.find((a) => a.startsWith("--dir="));
  const csvBaseDir = baseDirArg ? baseDirArg.replace("--dir=", "") : DEFAULT_CSV_BASE_DIR;

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL missing from environment.");
  }

  const sql = postgres(process.env.DATABASE_URL, { prepare: false });

  try {
    console.log(
      `\n=== PRECISION OPTICS MULTI-STORE VENDORS, PURCHASES, LEDGER & RETURNS (${isApply ? "LIVE APPLY" : "DRY-RUN"}) ===`
    );

    const shopRows = await sql<{ id: string; name: string }[]>`
      SELECT id, name FROM shops WHERE organization_id = ${PRECISION_ORG_ID}
    `;
    const resolvedBranches: Array<{ dirName: string; shopId: string; shopName: string }> = [];
    for (const b of BRANCH_DIR_MAP) {
      const match = shopRows.find((s) => s.name.toLowerCase().includes(b.shopNameMatch));
      if (!match) {
        throw new Error(`Could not resolve shop matching "${b.shopNameMatch}" in org ${PRECISION_ORG_ID}`);
      }
      resolvedBranches.push({ dirName: b.dirName, shopId: match.id, shopName: match.name });
    }
    console.log("Resolved 4 branches:", resolvedBranches);

    // 1. Load existing vendors and inventory metadata
    const existingVendors = await sql<any[]>`
      SELECT * FROM vendors WHERE organization_id = ${PRECISION_ORG_ID}
    `;
    const existingInvVendors = await sql<
      { shop_id: string; vname: string; category: string }[]
    >`
      SELECT DISTINCT shop_id, trim(vendor_name) AS vname, category
      FROM inventory
      WHERE organization_id = ${PRECISION_ORG_ID}
        AND vendor_name IS NOT NULL
        AND trim(vendor_name) != ''
    `;

    // Master canonical vendor registry keyed by matchKey OR gstin
    const masterVendors = new Map<string, ConsolidatedVendor>();
    const gstinToKey = new Map<string, string>();
    const nameKeyToMaster = new Map<string, string>();

    const getOrCreateMaster = (
      rawName: string,
      primaryShopId: string,
      candidateGstin?: string | null
    ): ConsolidatedVendor => {
      const cleanName = rawName.replace(/\s+/g, " ").trim();
      const matchKey = canonicalizeVendorMatchKey(cleanName);
      const upperGstin =
        candidateGstin && GSTIN_FORMAT_REGEX.test(candidateGstin.toUpperCase())
          ? candidateGstin.toUpperCase()
          : null;

      let existingKey: string | undefined;
      if (upperGstin && gstinToKey.has(upperGstin)) {
        existingKey = gstinToKey.get(upperGstin);
      } else if (nameKeyToMaster.has(matchKey)) {
        existingKey = nameKeyToMaster.get(matchKey);
      } else {
        // Check prefix match e.g. DHANSRI ENTERPRISES vs DHANSRI ENTERPRISES NOIDA when GSTIN matches later
        existingKey = undefined;
      }

      if (existingKey && masterVendors.has(existingKey)) {
        const rec = masterVendors.get(existingKey)!;
        rec.aliases.add(cleanName);
        if (upperGstin && !rec.gstin) {
          rec.gstin = upperGstin;
          gstinToKey.set(upperGstin, existingKey);
        }
        if (matchKey) nameKeyToMaster.set(matchKey, existingKey);
        return rec;
      }

      const key = matchKey || cleanName.toUpperCase();
      const rec: ConsolidatedVendor = {
        primaryShopId,
        name: cleanName,
        matchKey: key,
        gstin: upperGstin,
        panNumber: upperGstin ? extractGSTINMetadata(upperGstin).pan : null,
        contactPerson: null,
        phone: null,
        email: null,
        address: null,
        city: null,
        state: upperGstin ? extractGSTINMetadata(upperGstin).stateName : null,
        pincode: null,
        taxPreference: "CGST_SGST",
        category: "GENERAL",
        itemLabels: new Set(),
        aliases: new Set([cleanName]),
        legacyExternalIds: {},
        notesSet: new Set(),
        branchLatestClosingBalance: new Map(),
      };
      masterVendors.set(key, rec);
      nameKeyToMaster.set(key, key);
      if (upperGstin) gstinToKey.set(upperGstin, key);
      return rec;
    };

    // Seed with existing DB vendors first (preserves Lux/2026/11762 link)
    for (const ev of existingVendors) {
      const rec = getOrCreateMaster(ev.name, ev.shop_id, ev.gstin);
      rec.id = ev.id;
      rec.contactPerson = ev.contact_person || null;
      rec.phone = ev.phone || null;
      rec.email = ev.email || null;
      rec.address = ev.address || null;
      rec.city = ev.city || null;
      rec.state = ev.state || rec.state;
      rec.pincode = ev.pincode || null;
      rec.taxPreference = ev.tax_preference === "IGST" ? "IGST" : "CGST_SGST";
      if (Array.isArray(ev.aliases)) {
        for (const a of ev.aliases) rec.aliases.add(a);
      }
      if (ev.legacy_external_ids && typeof ev.legacy_external_ids === "object") {
        Object.assign(rec.legacyExternalIds, ev.legacy_external_ids);
      }
    }

    // Parse all CSVs across 4 branches
    interface BranchData {
      branch: { dirName: string; shopId: string; shopName: string };
      venRows: Array<Record<string, string>>;
      purRows: Array<Record<string, string>>;
      detByKey: Map<string, Array<Record<string, string>>>;
      payRows: Array<Record<string, string>>;
      retRows: Array<Record<string, string>>;
      retDetBySr: Map<string, Array<Record<string, string>>>;
      legacyIdToMasterKey: Map<string, string>;
    }

    const allBranchesData: BranchData[] = [];

    for (const branch of resolvedBranches) {
      const dirPath = path.join(csvBaseDir, branch.dirName);
      const venRows = readCsvMultiline(path.join(dirPath, "VEN_LIST.csv"));
      const purRows = readCsvMultiline(path.join(dirPath, "tblPurchase.csv"));
      const purDetRows = readCsvMultiline(path.join(dirPath, "tblPurchaseDetails.csv"));
      const payRows = readCsvMultiline(path.join(dirPath, "tblPurPayDetails.csv"));
      const retRows = readCsvMultiline(path.join(dirPath, "tblPurReturn.csv"));
      const retDetRows = readCsvMultiline(path.join(dirPath, "tblPurReturnDetails.csv"));

      const detByKey = new Map<string, Array<Record<string, string>>>();
      for (const dt of purDetRows) {
        const k = `${dt.ID}::${dt.InvoiceNo}`;
        if (!detByKey.has(k)) detByKey.set(k, []);
        detByKey.get(k)!.push(dt);
      }

      const retDetBySr = new Map<string, Array<Record<string, string>>>();
      for (const rt of retDetRows) {
        const sr = (rt.SRNo || "").trim();
        if (!sr) continue;
        if (!retDetBySr.has(sr)) retDetBySr.set(sr, []);
        retDetBySr.get(sr)!.push(rt);
      }

      const legacyIdToMasterKey = new Map<string, string>();

      // Pass 1: VEN_LIST.csv
      for (const vr of venRows) {
        const parsed = parseDrishtiVendorRow(vr);
        if (!parsed) continue;
        const rec = getOrCreateMaster(parsed.name, branch.shopId, parsed.gstin);
        if (!rec.contactPerson && parsed.contactPerson) rec.contactPerson = parsed.contactPerson;
        if (!rec.phone && parsed.phone) rec.phone = parsed.phone;
        if (!rec.email && parsed.email) rec.email = parsed.email;
        if (!rec.address && parsed.address) rec.address = parsed.address;
        if (!rec.city && parsed.city) rec.city = parsed.city;
        if (!rec.state && parsed.state) rec.state = parsed.state;
        if (!rec.pincode && parsed.pincode) rec.pincode = parsed.pincode;
        if (parsed.taxPreference === "IGST") rec.taxPreference = "IGST";
        if (parsed.legacyVId) {
          rec.legacyExternalIds[branch.dirName] = parsed.legacyVId;
          legacyIdToMasterKey.set(parsed.legacyVId, rec.matchKey);
        }
        for (const n of parsed.notesParts) rec.notesSet.add(n);
      }

      // Pass 2: tblPurchase.csv vendors + item categories + legacy ID map (captures ID=0 & vendors missing from VEN_LIST)
      for (const pr of purRows) {
        const rawVName = (pr.CustomerName || "").replace(/\s+/g, " ").trim();
        if (!rawVName) continue;
        const rec = getOrCreateMaster(rawVName, branch.shopId, null);
        if (pr.ID && !legacyIdToMasterKey.has(pr.ID)) {
          legacyIdToMasterKey.set(pr.ID, rec.matchKey);
          if (!rec.legacyExternalIds[branch.dirName]) {
            rec.legacyExternalIds[branch.dirName] = pr.ID;
          }
        }
        const ph = normalizeVendorPhone(pr.Phone).primary;
        if (!rec.phone && ph) rec.phone = ph;
        const addr = [pr.Address, pr.Area].map((s) => (s || "").trim()).filter((s) => s && s !== "-").join(", ");
        if (!rec.address && addr) rec.address = addr;
        if (!rec.city && pr.City && pr.City !== "-") rec.city = pr.City.slice(0, 100);

        const items = detByKey.get(`${pr.ID}::${pr.BookingNo}`) || [];
        for (const it of items) {
          if (it.Item) rec.itemLabels.add(it.Item);
        }
      }

      // Pass 3: tblPurReturn.csv vendors (may have GSTIN even when VEN_LIST missed it!)
      for (const rr of retRows) {
        const rawVName = (rr.CustomerName || "").replace(/\s+/g, " ").trim();
        if (!rawVName) continue;
        const rec = getOrCreateMaster(rawVName, branch.shopId, rr.GSTIN);
        if (rr.ID && !legacyIdToMasterKey.has(rr.ID)) {
          legacyIdToMasterKey.set(rr.ID, rec.matchKey);
        }
        const rItems = retDetBySr.get(rr.SRNo) || [];
        for (const it of rItems) {
          if (it.Item) rec.itemLabels.add(it.Item);
        }
      }

      // Track latest closing balance per vendor in branch from tblPurPayDetails.csv
      for (const py of payRows) {
        const mKey = legacyIdToMasterKey.get(py.ID);
        if (!mKey || !masterVendors.has(mKey)) continue;
        const cBal = Number(py.CBalance || 0);
        if (!Number.isNaN(cBal)) {
          masterVendors.get(mKey)!.branchLatestClosingBalance.set(branch.shopId, cBal);
        }
      }

      allBranchesData.push({
        branch,
        venRows,
        purRows,
        detByKey,
        payRows,
        retRows,
        retDetBySr,
        legacyIdToMasterKey,
      });
    }

    // Pass 4: Incorporate genuine suppliers from existing DB inventory.vendor_name
    let invOnlyMatchedAliases = 0;
    let invOnlyNewVendors = 0;
    for (const iv of existingInvVendors) {
      const upper = iv.vname.toUpperCase().replace(/\s+/g, " ").trim();
      if (NON_VENDOR_INVENTORY_TOKENS.has(upper)) continue;
      const mk = canonicalizeVendorMatchKey(upper);
      const existed = nameKeyToMaster.has(mk);
      const rec = getOrCreateMaster(upper, iv.shop_id, null);
      rec.itemLabels.add(iv.category);
      if (existed) invOnlyMatchedAliases++;
      else invOnlyNewVendors++;
    }

    // Derive final specialization category for every consolidated vendor
    for (const rec of masterVendors.values()) {
      rec.category = resolveVendorCategoryFromItems(rec.itemLabels);
      if (
        rec.name.toUpperCase().includes("PRECISION OPTICS") ||
        rec.name.toUpperCase().includes("WAREHOUSE")
      ) {
        rec.notesSet.add("Internal inter-branch / warehouse supply entity");
      }
    }

    console.log(
      `Consolidated ${masterVendors.size} unique canonical suppliers across 4 stores (existing=${existingVendors.length}, invAliases=${invOnlyMatchedAliases}, invNew=${invOnlyNewVendors}).`
    );

    // Dry-run summary metrics
    const metrics: any[] = [];
    for (const bd of allBranchesData) {
      const realPurchases = bd.purRows.filter((p) => p.ITEM_TYPE !== "PAYMENT");
      let totalVal = 0;
      let challanCount = 0;
      let invoiceCount = 0;
      let detCount = 0;
      for (const p of realPurchases) {
        if (p.ITEM_TYPE === "CHALLAN") challanCount++;
        else invoiceCount++;
        totalVal += Number(p.GrandTotal || 0);
        detCount += (bd.detByKey.get(`${p.ID}::${p.BookingNo}`) || []).length;
      }
      metrics.push({
        branch: bd.branch.shopName,
        taxInvoices: invoiceCount,
        challans: challanCount,
        detailItems: detCount,
        ledgerEntries: bd.payRows.length,
        returns: bd.retRows.length,
        csvGrandTotal: Math.round(totalVal * 100) / 100,
      });
    }
    console.table(metrics);

    if (!isApply) {
      console.log("\nDry-run finished cleanly. Re-run with --apply to write to Supabase Postgres.");
      await sql.end();
      return;
    }

    // =========================================================================
    // LIVE APPLY TRANSACTIONAL PIPELINE
    // =========================================================================

    // A. Fix existing PO #Lux/2026/11762 GST total bug cleanly
    const existingPOs = await sql<any[]>`
      SELECT id, tax_type, round_off, discount_amount
      FROM purchase_orders
      WHERE organization_id = ${PRECISION_ORG_ID} AND legacy_external_key IS NULL
    `;
    for (const po of existingPOs) {
      const poItems = await sql<any[]>`
        SELECT quantity, unit_price, base_price, cgst_amount, sgst_amount, igst_amount, total_purchase_price
        FROM purchase_order_items WHERE purchase_order_id = ${po.id}
      `;
      if (poItems.length > 0) {
        const fixed = calculatePurchaseOrderTotals(
          poItems.map((it) => ({
            quantity: Number(it.quantity) || 1,
            unitPrice: Number(it.unit_price) || 0,
            basePrice: Number(it.base_price) || 0,
            cgstAmount: Number(it.cgst_amount) || 0,
            sgstAmount: Number(it.sgst_amount) || 0,
            igstAmount: Number(it.igst_amount) || 0,
            totalPurchasePrice: Number(it.total_purchase_price) || 0,
          })),
          po.tax_type || "SGST_CGST",
          Number(po.round_off) || 0,
          Number(po.discount_amount) || 0
        );
        await sql`
          UPDATE purchase_orders
          SET total_unit_amount = ${fixed.totalUnitAmount.toFixed(2)},
              total_base_price = ${fixed.totalBasePrice.toFixed(2)},
              total_gst_amount = ${fixed.totalGstAmount.toFixed(2)},
              total_purchase = ${fixed.totalPurchase.toFixed(2)},
              total_net_purchase = ${fixed.totalNetPurchase.toFixed(2)},
              balance_due = ${fixed.totalNetPurchase.toFixed(2)}
          WHERE id = ${po.id}
        `;
      }
    }

    // B. Upsert all canonical vendors cleanly
    for (const rec of masterVendors.values()) {
      const totalCurBal = [...rec.branchLatestClosingBalance.values()].reduce((a, b) => a + b, 0);
      const notesStr = rec.notesSet.size > 0 ? [...rec.notesSet].join(" | ") : null;
      const aliasesJson = JSON.stringify([...rec.aliases]);
      const legacyIdsJson = JSON.stringify(rec.legacyExternalIds);

      if (rec.id) {
        await sql`
          UPDATE vendors
          SET category = ${rec.category},
              contact_person = COALESCE(${rec.contactPerson}, contact_person),
              phone = COALESCE(${rec.phone}, phone),
              email = COALESCE(${rec.email}, email),
              gstin = COALESCE(${rec.gstin}, gstin),
              pan_number = COALESCE(${rec.panNumber}, pan_number),
              address = COALESCE(${rec.address}, address),
              city = COALESCE(${rec.city}, city),
              state = COALESCE(${rec.state}, state),
              pincode = COALESCE(${rec.pincode}, pincode),
              tax_preference = ${rec.taxPreference},
              current_balance = ${totalCurBal.toFixed(2)},
              aliases = ${aliasesJson}::jsonb,
              legacy_external_ids = ${legacyIdsJson}::jsonb,
              notes = COALESCE(NULLIF(${notesStr}, ''), notes),
              updated_at = NOW()
          WHERE id = ${rec.id}
        `;
      } else {
        const [inserted] = await sql<{ id: string }[]>`
          INSERT INTO vendors (
            shop_id, organization_id, name, category, contact_person, phone, email,
            gstin, pan_number, address, city, state, pincode,
            tax_preference, opening_balance, current_balance, aliases, legacy_external_ids,
            is_active, notes
          ) VALUES (
            ${rec.primaryShopId}, ${PRECISION_ORG_ID}, ${rec.name}, ${rec.category},
            ${rec.contactPerson}, ${rec.phone}, ${rec.email},
            ${rec.gstin}, ${rec.panNumber}, ${rec.address}, ${rec.city}, ${rec.state}, ${rec.pincode},
            ${rec.taxPreference}, '0.00', ${totalCurBal.toFixed(2)}, ${aliasesJson}::jsonb, ${legacyIdsJson}::jsonb,
            true, ${notesStr}
          )
          ON CONFLICT (organization_id, name) DO UPDATE SET
            category = EXCLUDED.category,
            contact_person = COALESCE(EXCLUDED.contact_person, vendors.contact_person),
            phone = COALESCE(EXCLUDED.phone, vendors.phone),
            email = COALESCE(EXCLUDED.email, vendors.email),
            gstin = COALESCE(EXCLUDED.gstin, vendors.gstin),
            pan_number = COALESCE(EXCLUDED.pan_number, vendors.pan_number),
            address = COALESCE(EXCLUDED.address, vendors.address),
            city = COALESCE(EXCLUDED.city, vendors.city),
            state = COALESCE(EXCLUDED.state, vendors.state),
            pincode = COALESCE(EXCLUDED.pincode, vendors.pincode),
            tax_preference = EXCLUDED.tax_preference,
            current_balance = EXCLUDED.current_balance,
            aliases = EXCLUDED.aliases,
            legacy_external_ids = EXCLUDED.legacy_external_ids,
            notes = COALESCE(EXCLUDED.notes, vendors.notes),
            updated_at = NOW()
          RETURNING id
        `;
        rec.id = inserted.id;
      }
    }
    console.log(`Upserted ${masterVendors.size} vendors into Postgres.`);

    // Build fast alias->vendorId map for inventory & purchase resolution
    const aliasToVendorId = new Map<string, string>();
    const matchKeyToVendor = new Map<string, ConsolidatedVendor>();
    for (const rec of masterVendors.values()) {
      if (!rec.id) continue;
      matchKeyToVendor.set(rec.matchKey, rec);
      aliasToVendorId.set(rec.matchKey, rec.id);
      for (const a of rec.aliases) {
        aliasToVendorId.set(a.toUpperCase().replace(/\s+/g, " ").trim(), rec.id);
        aliasToVendorId.set(canonicalizeVendorMatchKey(a), rec.id);
      }
    }

    // C. Backfill inventory.vendor_id across all 4 branches (WITHOUT changing stock quantities)
    let linkedInvCount = 0;
    const distinctInvVendorNames = await sql<{ vname: string }[]>`
      SELECT DISTINCT trim(vendor_name) AS vname
      FROM inventory
      WHERE organization_id = ${PRECISION_ORG_ID}
        AND vendor_name IS NOT NULL AND trim(vendor_name) != '' AND vendor_id IS NULL
    `;
    for (const row of distinctInvVendorNames) {
      const up = row.vname.toUpperCase().replace(/\s+/g, " ").trim();
      const vid = aliasToVendorId.get(up) || aliasToVendorId.get(canonicalizeVendorMatchKey(up));
      if (vid) {
        const res = await sql`
          UPDATE inventory
          SET vendor_id = ${vid}
          WHERE organization_id = ${PRECISION_ORG_ID}
            AND vendor_id IS NULL
            AND trim(vendor_name) = ${row.vname}
        `;
        linkedInvCount += res.count;
      }
    }
    console.log(`Linked inventory.vendor_id on ${linkedInvCount} existing stock rows (0 qty changes).`);

    // D. Per-branch transactionally import Purchase Orders, Items, Payments Ledger, and Purchase Returns
    for (const bd of allBranchesData) {
      const { branch, purRows, detByKey, payRows, retRows, retDetBySr, legacyIdToMasterKey } = bd;
      console.log(`\nProcessing branch "${branch.shopName}" (${branch.shopId})...`);

      // Build shop inventory lookup maps (product_code -> id, purchase_invoice_no -> id[])
      const shopInv = await sql<{ id: string; product_code: string | null; purchase_invoice_no: string | null; name: string }[]>`
        SELECT id, product_code, purchase_invoice_no, name
        FROM inventory
        WHERE shop_id = ${branch.shopId}
      `;
      const invByCode = new Map<string, string>();
      const invByPInvName = new Map<string, string>();
      for (const iv of shopInv) {
        if (iv.product_code) invByCode.set(iv.product_code.toUpperCase().trim(), iv.id);
        if (iv.purchase_invoice_no) {
          invByPInvName.set(`${iv.purchase_invoice_no.toUpperCase()}::${iv.name.toUpperCase()}`, iv.id);
        }
      }

      const resolveVendorForRow = (legacyId: string, rawName?: string): ConsolidatedVendor | null => {
        if (rawName) {
          const mk = canonicalizeVendorMatchKey(rawName);
          if (matchKeyToVendor.has(mk)) return matchKeyToVendor.get(mk)!;
        }
        const mKey = legacyIdToMasterKey.get(legacyId);
        if (mKey && matchKeyToVendor.has(mKey)) return matchKeyToVendor.get(mKey)!;
        return null;
      };

      const poNumberToId = new Map<string, string>();

      await sql.begin(async (tx) => {
        // 1. Purchase Orders + Line Items
        const realPurchases = purRows.filter((p) => p.ITEM_TYPE !== "PAYMENT");
        const headerBatch: any[] = [];
        const itemsByLegacyKey = new Map<string, any[]>();

        for (const p of realPurchases) {
          const vendor = resolveVendorForRow(p.ID, p.CustomerName);
          const docType = p.ITEM_TYPE === "CHALLAN" ? "DELIVERY_CHALLAN" : "TAX_INVOICE";
          const legacyKey = `${branch.shopId}:${p.ID}:${p.BookingNo}:${p.ITEM_TYPE || "PUR"}`;
          const purchaseDate = normalizeDrishtiDate(p.BookingDate) || "2020-01-01";
          const dueDate = normalizeDrishtiDate(p.Due_Date);
          const rawBillNo = (p.ORDER_NO || "").trim();
          const purchaseNumber = rawBillNo && rawBillNo !== "-" ? rawBillNo : `V${p.ID}-${p.BookingNo}`;
          const taxRule: "INCLUDE" | "EXCLUDE" = p.TAXIE === "I" ? "INCLUDE" : "EXCLUDE";
          const taxType: "IGST" | "SGST_CGST" =
            vendor?.taxPreference === "IGST" ? "IGST" : "SGST_CGST";

          const rawItems = detByKey.get(`${p.ID}::${p.BookingNo}`) || [];
          const mappedItems: any[] = [];

          if (rawItems.length > 0) {
            for (let idx = 0; idx < rawItems.length; idx++) {
              const dt = rawItems[idx];
              const recon = reconstructDrishtiPurchaseLine({
                rate: Number(dt.Rate || 0),
                qty: Number(dt.Qty || 1),
                discount: Number(dt.Discount || 0),
                pGst: Number(dt.P_GST || 0),
                gstAmountRaw: Number(dt.GST || 0),
                netTotalRaw: Number(dt.NetTotal || 0),
                taxRule,
                taxType,
              });
              const pCode = dt.PCode && dt.PCode !== "-" ? dt.PCode.trim() : null;
              const brand = dt.Brand && dt.Brand !== "-" ? dt.Brand.trim() : null;
              const desc = (dt.ItemDescription || "").trim();
              const cat = normalizeSystemCategory(dt.Item);
              const productName = desc || [brand, cat].filter(Boolean).join(" ") || `Item #${idx + 1}`;
              const hsnCode = dt.HSNCode && dt.HSNCode !== "-" ? dt.HSNCode.trim() : getDefaultHsnForCategory(cat);

              let invId: string | null = null;
              if (pCode) invId = invByCode.get(pCode.toUpperCase()) || null;
              if (!invId && purchaseNumber) {
                invId =
                  invByPInvName.get(
                    `${purchaseNumber.toUpperCase()}::${[brand, productName].filter(Boolean).join(" ").toUpperCase()}`
                  ) || null;
              }

              mappedItems.push({
                inventoryId: invId,
                serialNumber: Number(dt.SrNo) || idx + 1,
                productName: productName.slice(0, 255),
                productCode: pCode ? pCode.slice(0, 100) : null,
                brand: brand ? brand.slice(0, 255) : null,
                category: cat,
                details: dt.Item ? `Drishti Category: ${dt.Item}` : null,
                isReturned: dt.SalesReturn === "True",
                hsnCode: hsnCode.slice(0, 20),
                ...recon,
              });
            }
          }

          const billDiscount = Math.max(0, Number(p.DiscountRs || 0));
          const grandTotal = Math.max(0, Number(p.GrandTotal || 0));
          let summary = calculatePurchaseOrderTotals(
            mappedItems.map((it) => ({
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              basePrice: it.basePrice,
              cgstAmount: it.cgstAmount,
              sgstAmount: it.sgstAmount,
              igstAmount: it.igstAmount,
              totalPurchasePrice: it.totalPurchasePrice,
            })),
            taxType,
            0,
            billDiscount
          );

          let roundOff = 0;
          if (mappedItems.length === 0) {
            // Header-only voucher fallback
            const totalAmt = Math.max(0, Number(p.TotalAmount || 0));
            const gstAmt = Math.max(0, Number(p.SalesTaxRs || 0));
            summary = {
              totalQuantity: Math.max(0, Math.round(Number(p.TQty || 0))),
              totalUnitAmount: grandTotal,
              totalBasePrice: taxRule === "INCLUDE" ? Math.max(0, grandTotal - gstAmt) : totalAmt,
              totalGstAmount: gstAmt,
              totalPurchase: grandTotal,
              totalNetPurchase: grandTotal,
            };
          } else if (grandTotal > 0 && Math.abs(grandTotal - summary.totalNetPurchase) <= 5) {
            roundOff = Number((grandTotal - summary.totalNetPurchase).toFixed(2));
            summary.totalNetPurchase = grandTotal;
          }

          const paidAmt = Math.max(0, Number(p.PAY || 0));
          const balDue = Math.max(0, Number((summary.totalNetPurchase - paidAmt).toFixed(2)));
          const payStatus =
            summary.totalNetPurchase <= 0 || paidAmt >= summary.totalNetPurchase
              ? "PAID"
              : paidAmt > 0
                ? "PARTIAL"
                : "UNPAID";

          headerBatch.push({
            shop_id: branch.shopId,
            organization_id: PRECISION_ORG_ID,
            vendor_id: vendor?.id || null,
            vendor_name: (vendor?.name || p.CustomerName || "Supplier").slice(0, 255),
            purchase_number: purchaseNumber.slice(0, 100),
            purchase_date: purchaseDate,
            due_date: dueDate,
            document_type: docType,
            financial_year: (p.FinancialYear || "").slice(0, 20) || null,
            status: "COMPLETED",
            tax_rule: taxRule,
            tax_type: taxType,
            total_quantity: summary.totalQuantity,
            total_unit_amount: summary.totalUnitAmount.toFixed(2),
            total_base_price: summary.totalBasePrice.toFixed(2),
            discount_percent: (Number(p.DiscountPer || 0) || 0).toFixed(2),
            discount_amount: billDiscount.toFixed(2),
            total_gst_amount: summary.totalGstAmount.toFixed(2),
            total_purchase: summary.totalPurchase.toFixed(2),
            round_off: roundOff.toFixed(2),
            total_net_purchase: summary.totalNetPurchase.toFixed(2),
            paid_amount: paidAmt.toFixed(2),
            balance_due: balDue.toFixed(2),
            payment_status: payStatus,
            legacy_external_key: legacyKey.slice(0, 140),
            notes: p.REMARKS && p.REMARKS !== "-" ? p.REMARKS : null,
          });
          itemsByLegacyKey.set(legacyKey.slice(0, 140), mappedItems);
        }

        // Batch upsert purchase_orders in chunks of 400
        const upsertedPoIds: Array<{ id: string; legacy_external_key: string; purchase_number: string }> = [];
        for (let i = 0; i < headerBatch.length; i += 400) {
          const chunk = headerBatch.slice(i, i + 400);
          const insertedChunk = await (tx as any)`
            INSERT INTO purchase_orders ${(tx as any)(chunk)}
            ON CONFLICT (shop_id, legacy_external_key) DO UPDATE SET
              vendor_id = EXCLUDED.vendor_id,
              vendor_name = EXCLUDED.vendor_name,
              purchase_number = EXCLUDED.purchase_number,
              purchase_date = EXCLUDED.purchase_date,
              document_type = EXCLUDED.document_type,
              tax_rule = EXCLUDED.tax_rule,
              tax_type = EXCLUDED.tax_type,
              total_quantity = EXCLUDED.total_quantity,
              total_unit_amount = EXCLUDED.total_unit_amount,
              total_base_price = EXCLUDED.total_base_price,
              discount_amount = EXCLUDED.discount_amount,
              total_gst_amount = EXCLUDED.total_gst_amount,
              total_purchase = EXCLUDED.total_purchase,
              round_off = EXCLUDED.round_off,
              total_net_purchase = EXCLUDED.total_net_purchase,
              paid_amount = EXCLUDED.paid_amount,
              balance_due = EXCLUDED.balance_due,
              payment_status = EXCLUDED.payment_status,
              updated_at = NOW()
            RETURNING id, legacy_external_key, purchase_number
          `;
          upsertedPoIds.push(...insertedChunk);
        }

        // Replace items cleanly for upserted POs and insert all line items in chunks
        const allPoIds = upsertedPoIds.map((r) => r.id);
        for (let i = 0; i < allPoIds.length; i += 1000) {
          const idChunk = allPoIds.slice(i, i + 1000);
          await (tx as any)`DELETE FROM purchase_order_items WHERE purchase_order_id = ANY(${idChunk}::uuid[])`;
        }

        const itemInsertRows: any[] = [];
        for (const poRef of upsertedPoIds) {
          poNumberToId.set(poRef.purchase_number, poRef.id);
          const items = itemsByLegacyKey.get(poRef.legacy_external_key) || [];
          for (const it of items) {
            itemInsertRows.push({
              purchase_order_id: poRef.id,
              inventory_id: it.inventoryId,
              shop_id: branch.shopId,
              organization_id: PRECISION_ORG_ID,
              serial_number: it.serialNumber,
              product_name: it.productName,
              product_code: it.productCode,
              brand: it.brand,
              category: it.category,
              details: it.details,
              unit_price: it.unitPrice.toFixed(2),
              base_price: it.basePrice.toFixed(2),
              discount_percent: it.discountPercent.toFixed(2),
              discount_amount: it.discountAmount.toFixed(2),
              is_returned: it.isReturned,
              hsn_code: it.hsnCode,
              gst_percent: it.gstPercent.toFixed(2),
              cgst_percent: it.cgstPercent.toFixed(2),
              cgst_amount: it.cgstAmount.toFixed(2),
              sgst_percent: it.sgstPercent.toFixed(2),
              sgst_amount: it.sgstAmount.toFixed(2),
              igst_percent: it.igstPercent.toFixed(2),
              igst_amount: it.igstAmount.toFixed(2),
              purchase_price: it.purchasePrice.toFixed(2),
              quantity: it.quantity,
              total_purchase_price: it.totalPurchasePrice.toFixed(2),
              retail_price: "0.00",
            });
          }
        }
        for (let i = 0; i < itemInsertRows.length; i += 800) {
          const chunk = itemInsertRows.slice(i, i + 800);
          await (tx as any)`INSERT INTO purchase_order_items ${(tx as any)(chunk)}`;
        }
        console.log(`  POs upserted: ${upsertedPoIds.length} | PO line items inserted: ${itemInsertRows.length}`);

        // 2. Vendor Payments / Ledger (tblPurPayDetails.csv)
        const ledgerBatch: any[] = [];
        for (const py of payRows) {
          const vendor = resolveVendorForRow(py.ID);
          if (!vendor?.id) continue;
          const legacyPayKey = `${branch.shopId}:${py.ID}:${py.SNO}:${py.Trans_Type || "TX"}`;
          const payDate = normalizeDrishtiDate(py.Dated) || "2020-01-01";
          const remarks = (py.Remarks || "").trim();
          const refMatch = remarks.match(/REF-NO\s*:\s*(.+)$/i);
          const refPoNum = refMatch ? refMatch[1].trim() : null;
          const linkedPoId = refPoNum ? poNumberToId.get(refPoNum) || null : null;

          ledgerBatch.push({
            shop_id: branch.shopId,
            organization_id: PRECISION_ORG_ID,
            vendor_id: vendor.id,
            purchase_order_id: linkedPoId,
            voucher_number: refPoNum ? refPoNum.slice(0, 100) : null,
            payment_date: payDate,
            payment_mode: py.PayMode && py.PayMode !== "-" ? py.PayMode.slice(0, 50) : "LEDGER",
            transaction_type: (py.Trans_Type || "PURCHASE").slice(0, 40),
            opening_balance: (Number(py.OBalance || 0) || 0).toFixed(2),
            debit_amount: (Number(py.Debit || 0) || 0).toFixed(2),
            credit_amount: (Number(py.Credit || 0) || 0).toFixed(2),
            closing_balance: (Number(py.CBalance || 0) || 0).toFixed(2),
            remarks: remarks || null,
            legacy_external_key: legacyPayKey.slice(0, 140),
          });
        }
        for (let i = 0; i < ledgerBatch.length; i += 600) {
          const chunk = ledgerBatch.slice(i, i + 600);
          await (tx as any)`
            INSERT INTO vendor_payments ${(tx as any)(chunk)}
            ON CONFLICT (shop_id, legacy_external_key) DO UPDATE SET
              purchase_order_id = EXCLUDED.purchase_order_id,
              opening_balance = EXCLUDED.opening_balance,
              debit_amount = EXCLUDED.debit_amount,
              credit_amount = EXCLUDED.credit_amount,
              closing_balance = EXCLUDED.closing_balance,
              remarks = EXCLUDED.remarks,
              updated_at = NOW()
          `;
        }
        console.log(`  Vendor ledger entries upserted: ${ledgerBatch.length}`);

        // 3. Purchase Returns (tblPurReturn.csv + tblPurReturnDetails.csv)
        if (retRows.length > 0) {
          const retBatch: any[] = [];
          const retItemsByKey = new Map<string, any[]>();

          for (const rr of retRows) {
            const vendor = resolveVendorForRow(rr.ID, rr.CustomerName);
            const legacyRetKey = `${branch.shopId}:RET:${rr.SRNo}`;
            const retDate = normalizeDrishtiDate(rr.Dated) || "2020-01-01";
            retBatch.push({
              shop_id: branch.shopId,
              organization_id: PRECISION_ORG_ID,
              vendor_id: vendor?.id || null,
              vendor_name: (vendor?.name || rr.CustomerName || "Supplier").slice(0, 255),
              vendor_gstin: GSTIN_FORMAT_REGEX.test((rr.GSTIN || "").trim())
                ? rr.GSTIN.trim().toUpperCase()
                : null,
              return_number: (rr.SRNo || "").slice(0, 100),
              return_date: retDate,
              financial_year: (rr.FinancialYear || "").slice(0, 20) || null,
              gross_amount: (Number(rr.GTotal || 0) || 0).toFixed(2),
              discount_amount: (Number(rr.Discount || 0) || 0).toFixed(2),
              gst_amount: (Number(rr.GST || 0) || 0).toFixed(2),
              net_amount: (Number(rr.NetTotal || 0) || 0).toFixed(2),
              status: "COMPLETED",
              notes: rr.Remarks && rr.Remarks !== "-" ? rr.Remarks : null,
              legacy_external_key: legacyRetKey.slice(0, 140),
            });

            const dts = retDetBySr.get(rr.SRNo) || [];
            retItemsByKey.set(
              legacyRetKey.slice(0, 140),
              dts.map((it, idx) => {
                const iCode = it.ItemCode && it.ItemCode !== "-" ? it.ItemCode.trim() : null;
                const invId = iCode ? invByCode.get(iCode.toUpperCase()) || null : null;
                return {
                  inventoryId: invId,
                  serialNumber: Number(it.SNo) || idx + 1,
                  category: normalizeSystemCategory(it.Item),
                  hsnCode: it.HSNCode ? it.HSNCode.slice(0, 20) : null,
                  productCode: iCode ? iCode.slice(0, 100) : null,
                  brand: it.Brand && it.Brand !== "-" ? it.Brand.slice(0, 255) : null,
                  productName: (it.ItemDescription || it.Item || `Return Item #${idx + 1}`).slice(0, 255),
                  retailPrice: (Number(it.MRP || 0) || 0).toFixed(2),
                  quantity: Math.max(1, Math.round(Number(it.Qty || 1))),
                  discountAmount: (Number(it.Discount || 0) || 0).toFixed(2),
                  gstPercent: (Number(it.P_GST || 0) || 0).toFixed(2),
                  gstAmount: (Number(it.GST || 0) || 0).toFixed(2),
                  netTotal: (Number(it.NetTotal || 0) || 0).toFixed(2),
                };
              })
            );
          }

          const upsertedRets: Array<{ id: string; legacy_external_key: string }> = await (tx as any)`
            INSERT INTO purchase_returns ${(tx as any)(retBatch)}
            ON CONFLICT (shop_id, legacy_external_key) DO UPDATE SET
              vendor_id = EXCLUDED.vendor_id,
              vendor_name = EXCLUDED.vendor_name,
              net_amount = EXCLUDED.net_amount,
              gst_amount = EXCLUDED.gst_amount,
              updated_at = NOW()
            RETURNING id, legacy_external_key
          `;
          const retIds = upsertedRets.map((r) => r.id);
          await (tx as any)`DELETE FROM purchase_return_items WHERE purchase_return_id = ANY(${retIds}::uuid[])`;

          const retItemRows: any[] = [];
          for (const retRef of upsertedRets) {
            const list = retItemsByKey.get(retRef.legacy_external_key) || [];
            for (const it of list) {
              retItemRows.push({
                purchase_return_id: retRef.id,
                inventory_id: it.inventoryId,
                shop_id: branch.shopId,
                organization_id: PRECISION_ORG_ID,
                serial_number: it.serialNumber,
                category: it.category,
                hsn_code: it.hsnCode,
                product_code: it.productCode,
                brand: it.brand,
                product_name: it.productName,
                retail_price: it.retailPrice,
                quantity: it.quantity,
                discount_amount: it.discountAmount,
                gst_percent: it.gstPercent,
                gst_amount: it.gstAmount,
                net_total: it.netTotal,
              });
            }
          }
          if (retItemRows.length > 0) {
            await (tx as any)`INSERT INTO purchase_return_items ${(tx as any)(retItemRows)}`;
          }
          console.log(`  Purchase returns upserted: ${upsertedRets.length} | Return items: ${retItemRows.length}`);
        }
      });
    }

    console.log("\n=== LIVE IMPORT COMPLETE ===");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error("[import-precision-vendors-purchases] Failed:", err);
  process.exit(1);
});
