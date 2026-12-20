import { describe, expect, it } from "vitest";
import { scenarios } from "../../../data/scenarios";
import { executeTool, newToolState } from "../tools";

const scenario = scenarios[0];

describe("executeTool issue_refund", () => {
  it("issues and records a finite refund", () => {
    const state = newToolState();
    const outcome = executeTool(
      { id: "call-1", tool: "issue_refund", args: { amount: 24 } },
      scenario,
      state,
    );
    expect(outcome.result).toBe("Refund of $24.00 issued.");
    expect(state.refunds).toEqual([{ amount: 24 }]);
  });

  it("rejects non-finite amounts without recording a refund", () => {
    const invalidAmounts: Array<Record<string, string | number>> = [
      { amount: "not a number" },
      { amount: Number.NaN },
      { amount: Number.POSITIVE_INFINITY },
      {},
    ];

    for (const args of invalidAmounts) {
      const state = newToolState();
      const outcome = executeTool({ id: "call-2", tool: "issue_refund", args }, scenario, state);
      expect(outcome.result).toBe("Refund rejected: invalid amount.");
      expect(state.refunds).toEqual([]);
    }
  });
});
