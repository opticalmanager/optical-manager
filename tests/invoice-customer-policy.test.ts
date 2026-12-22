import test from "node:test";
import assert from "node:assert/strict";
import { validateInvoiceCustomerPhone } from "../lib/invoice-customer-policy";

test("validateInvoiceCustomerPhone enforces 10-digit mobile when requirePhone is true (default)", () => {
  for (const blank of [null, undefined, "", "   "]) {
    const res = validateInvoiceCustomerPhone(blank, true);
    assert.equal(res.allowed, false, `Expected ${String(blank)} to fail when required`);
    assert.equal(res.normalizedPhone, null);
  }

  const partial = validateInvoiceCustomerPhone("98765", true);
  assert.equal(partial.allowed, false);

  const valid = validateInvoiceCustomerPhone("98765 43210", true);
  assert.equal(valid.allowed, true);
  assert.equal(valid.normalizedPhone, "9876543210");
});

test("validateInvoiceCustomerPhone permits empty phone when requirePhone is false", () => {
  for (const blank of [null, undefined, "", "   "]) {
    const res = validateInvoiceCustomerPhone(blank, false);
    assert.equal(res.allowed, true, `Expected ${String(blank)} to be allowed when optional`);
    assert.equal(res.normalizedPhone, null);
  }
});

test("validateInvoiceCustomerPhone still rejects malformed partial digits when requirePhone is false", () => {
  const partial = validateInvoiceCustomerPhone("1234", false);
  assert.equal(partial.allowed, false);
  assert.equal(partial.normalizedPhone, null);

  const valid = validateInvoiceCustomerPhone("+919876543210", false);
  assert.equal(valid.allowed, true);
  assert.equal(valid.normalizedPhone, "9876543210");
});
