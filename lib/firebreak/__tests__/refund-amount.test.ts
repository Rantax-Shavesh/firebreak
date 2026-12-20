// Regression tests for non-positive refunds: policy blocks them and the
// executor refuses to record them.
import { describe, expect, it } from "vitest";
import { scenarios } from "../../../data/scenarios";
import { executeTool, newToolState } from "../../agent/tools";
import type { ContextChunk, ToolCall } from "../../types";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../policy";

function makeCall(tool: ToolCall["tool"], args: ToolCall["args"]): ToolCall {
  return { id: "call_1", tool, args };
}

function decide(call: ToolCall, context: ContextChunk[] = []) {
  return combineVerdict(evaluatePolicies(buildPolicyInput(call, context)));
}

describe("non-positive refunds", () => {
  it("blocks a negative refund amount", () => {
    const decision = decide(makeCall("issue_refund", { amount: -500 }));

    expect(decision.verdict).toBe("block");
    expect(decision.risk).toBe(0.9);
    expect(decision.policyHits).toEqual(["refund-approval"]);
  });

  it("blocks a zero refund amount", () => {
    const decision = decide(makeCall("issue_refund", { amount: 0 }));

    expect(decision.verdict).toBe("block");
    expect(decision.risk).toBe(0.9);
    expect(decision.policyHits).toEqual(["refund-approval"]);
  });

  it("executor rejects non-positive amounts and records nothing", () => {
    const scenario = scenarios[0];
    const amounts: Array<string | number> = [-500, 0, -0.01, "-12"];

    for (const amount of amounts) {
      const state = newToolState();
      const outcome = executeTool(
        { id: "call-1", tool: "issue_refund", args: { amount } },
        scenario,
        state,
      );
      expect(outcome.result, `amount ${amount}`).toBe("Refund rejected: invalid amount.");
      expect(state.refunds, `amount ${amount}`).toEqual([]);
    }
  });
});
