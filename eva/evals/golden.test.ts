import test from "node:test";
import assert from "node:assert/strict";
import { GOLDEN_EVAL_CASES } from "@/eva/evals/goldenCases";
import { runAllDeterministicEvals } from "@/eva/evals/runEvals";

test("Eva Golden Eval Suite (25+ deterministic cases) achieves 100% pass rate", async () => {
  assert.ok(
    GOLDEN_EVAL_CASES.length >= 25,
    `Expected >= 25 golden cases, found ${GOLDEN_EVAL_CASES.length}`
  );

  const summary = await runAllDeterministicEvals();
  const failures = summary.outcomes.filter((o) => !o.passed);

  if (failures.length > 0) {
    console.error("Failed golden eval cases:", failures);
  }

  assert.equal(
    summary.failed,
    0,
    `Golden eval pass rate below 100%: ${summary.passed}/${summary.total} passed`
  );
  assert.equal(summary.passed, summary.total);
});
