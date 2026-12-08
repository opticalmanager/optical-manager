import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  shopScopeKey,
  orgScopeKey,
  sanitizeTimeframe,
  sanitizeTaxRule,
  parseUiPreferencesCookie,
  serializeUiPreferencesCookie,
  getScopedUiPreference,
  resolveEffectivePreference,
} from "../lib/ui-preferences";

describe("Scoped UI Preferences Cookie Utilities", () => {
  it("sanitizes timeframes and tax rules strictly", () => {
    assert.equal(sanitizeTimeframe("24h"), "24h");
    assert.equal(sanitizeTimeframe("30D"), "30d");
    assert.equal(sanitizeTimeframe("all"), "all");
    assert.equal(sanitizeTimeframe("invalid_range"), undefined);
    assert.equal(sanitizeTimeframe(null), undefined);

    assert.equal(sanitizeTaxRule("INCLUDE"), "INCLUDE");
    assert.equal(sanitizeTaxRule("exclude"), "EXCLUDE");
    assert.equal(sanitizeTaxRule("other"), undefined);
  });

  it("serializes and parses multi-store preferences independently without leaking across stores", () => {
    const punjabScope = shopScopeKey("shop-punjab");
    const precisionScope = shopScopeKey("shop-precision");
    const ownerScope = orgScopeKey("org-1");

    const raw = serializeUiPreferencesCookie({
      [punjabScope]: {
        ordersTimeframe: "24h",
        dashboardTimeframe: "7d",
        invoiceTaxRule: "EXCLUDE",
      },
      [precisionScope]: {
        ordersTimeframe: "90d",
        invoiceTaxRule: "INCLUDE",
      },
      [ownerScope]: {
        ownerDashboardTimeframe: "12m",
        ownerAnalyticsTimeframe: "ytd",
      },
    });

    const parsed = parseUiPreferencesCookie(raw);
    assert.equal(getScopedUiPreference(parsed, punjabScope, "ordersTimeframe"), "24h");
    assert.equal(getScopedUiPreference(parsed, punjabScope, "invoiceTaxRule"), "EXCLUDE");
    assert.equal(getScopedUiPreference(parsed, precisionScope, "ordersTimeframe"), "90d");
    assert.equal(getScopedUiPreference(parsed, precisionScope, "invoiceTaxRule"), "INCLUDE");
    assert.equal(getScopedUiPreference(parsed, ownerScope, "ownerDashboardTimeframe"), "12m");
    assert.equal(getScopedUiPreference(parsed, ownerScope, "ownerAnalyticsTimeframe"), "ytd");
  });

  it("prioritizes explicit URL parameter > saved user preference > fallback default", () => {
    assert.equal(resolveEffectivePreference("7d", "90d", "30d"), "7d");
    assert.equal(resolveEffectivePreference(undefined, "90d", "30d"), "90d");
    assert.equal(resolveEffectivePreference(undefined, undefined, "30d"), "30d");

    assert.equal(resolveEffectivePreference(undefined, "EXCLUDE", "INCLUDE"), "EXCLUDE");
    assert.equal(resolveEffectivePreference(undefined, undefined, "INCLUDE"), "INCLUDE");
  });

  it("handles malformed or tampered cookie strings gracefully without throwing", () => {
    assert.deepEqual(parseUiPreferencesCookie("not-valid-json%"), {});
    assert.deepEqual(parseUiPreferencesCookie("%5B1,2,3%5D"), {});
    const tampered = encodeURIComponent(
      JSON.stringify({ "shop:1": { ordersTimeframe: "DROP TABLE", invoiceTaxRule: "BOGUS" } })
    );
    assert.deepEqual(parseUiPreferencesCookie(tampered), {});
  });
});
