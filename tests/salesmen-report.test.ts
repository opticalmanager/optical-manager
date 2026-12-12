import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeSalespersonName,
  resolvePreferredDisplayName,
  decodeSalespersonKey,
  UNASSIGNED_SALESPERSON_KEY,
  UNASSIGNED_SALESPERSON_LABEL,
} from "../lib/salesmen-report";

test("normalizeSalespersonName collapses whitespace and groups case-insensitively", () => {
  const a = normalizeSalespersonName("  Rahul   Sharma ");
  const b = normalizeSalespersonName("rahul sharma");

  assert.equal(a.isUnassigned, false);
  assert.equal(a.key, "rahul sharma");
  assert.equal(a.displayName, "Rahul Sharma");
  assert.equal(b.key, a.key);
});

test("normalizeSalespersonName marks empty and placeholder values as unassigned", () => {
  for (const val of [null, undefined, "", "   ", "-", "N/A", "na", "None", "null"]) {
    const res = normalizeSalespersonName(val);
    assert.equal(res.isUnassigned, true, `Expected ${String(val)} to be unassigned`);
    assert.equal(res.key, UNASSIGNED_SALESPERSON_KEY);
    assert.equal(res.displayName, UNASSIGNED_SALESPERSON_LABEL);
  }
});

test("resolvePreferredDisplayName picks most frequent capitalization variant", () => {
  const counts = new Map<string, number>([
    ["rahul sharma", 2],
    ["Rahul Sharma", 7],
    ["RAHUL SHARMA", 1],
  ]);

  assert.equal(resolvePreferredDisplayName(counts, "rahul sharma"), "Rahul Sharma");
});

test("decodeSalespersonKey handles URL-encoded names and unassigned sentinel", () => {
  assert.equal(decodeSalespersonKey("Rahul%20Sharma"), "rahul sharma");
  assert.equal(decodeSalespersonKey(UNASSIGNED_SALESPERSON_KEY), UNASSIGNED_SALESPERSON_KEY);
  assert.equal(
    decodeSalespersonKey(encodeURIComponent(UNASSIGNED_SALESPERSON_LABEL)),
    UNASSIGNED_SALESPERSON_KEY
  );
  assert.equal(decodeSalespersonKey("  Priya%20%20Verma "), "priya verma");
});
