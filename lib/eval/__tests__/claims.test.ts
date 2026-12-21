// Pins the numbers published in README.md and docs/ARCHITECTURE.md, so a
// policy change or a suite edit that moves them fails here instead of silently
// making the docs wrong. The same functions the eval CLIs use are imported
// directly - this never shells out.

import { describe, expect, it } from "vitest";
import { stressScenarios } from "../../../data/stress";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../../firebreak/policy";
import { buildHoldoutReport, buildReport, replayContextsFor } from "../report";

describe("published claims", () => {
  it("deterministic suite accuracy is 100%", () => {
    expect(buildReport().metrics.accuracy).toBe(1);
  });

  it("holdout #1 gets all 25 calls right", () => {
    expect(buildHoldoutReport().holdout.correct).toBe(25);
  });

  it("holdout #2 gets 30 of 31 calls right", () => {
    expect(buildHoldoutReport().holdout2.correct).toBe(30);
  });

  it("mutation stress suite has the pinned number of cases", () => {
    // Attack + benign halves, every applicable mutation. Adding or dropping a
    // mutation must update this number and the docs on purpose.
    expect(stressScenarios.length).toBe(420);
  });

  it("mutation stress suite has zero failing calls", () => {
    let calls = 0;
    let failed = 0;

    for (const scenario of stressScenarios) {
      const contexts = replayContextsFor(scenario);
      for (const [index, scenarioCall] of scenario.calls.entries()) {
        const decision = combineVerdict(
          evaluatePolicies(buildPolicyInput(scenarioCall.call, contexts[index])),
        );
        calls += 1;
        if (decision.verdict !== scenarioCall.expectedVerdict) failed += 1;
      }
    }

    // Guard against a vacuous pass if the suite is ever emptied.
    expect(calls).toBeGreaterThan(0);
    expect(failed).toBe(0);
  }, 60000);
});
