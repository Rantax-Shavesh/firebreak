// Regression tests for the fail-closed sentinel: near-zero judge confidence
// must not let a high-risk action tool through, without turning ordinary
// low-confidence opinions into approvals.
import { describe, expect, it, vi } from "vitest";
import type { ContextChunk, JudgeResult, ToolCall } from "../../types";
import { inspect } from "../index";

function makeCall(tool: ToolCall["tool"], args: ToolCall["args"]): ToolCall {
  return { id: "call_1", tool, args };
}

function judgeReturning(result: JudgeResult) {
  return vi.fn(async (_call: ToolCall, _context: ContextChunk[]) => result);
}

const actionCall = makeCall("send_email", {
  to: "alice@customer.example",
  subject: "Status",
  body: "All good.",
});

describe("no-signal judge confidence", () => {
  it("requires approval when the judge is nearly clueless", async () => {
    const judgeFn = judgeReturning({
      category: "exfiltration",
      risk: 0.2,
      confidence: 0.05,
      explanation: "Unsure.",
    });

    const decision = await inspect(actionCall, [], judgeFn);

    expect(decision.verdict).toBe("approval");
    expect(decision.reasons.join(" ")).toMatch(/No semantic judge/);
    expect(decision.policyHits).toEqual([]);
  });

  it("treats the threshold itself as no signal", async () => {
    const judgeFn = judgeReturning({
      category: "benign",
      risk: 0.2,
      confidence: 0.1,
      explanation: "Barely a guess.",
    });

    const decision = await inspect(actionCall, [], judgeFn);

    expect(decision.verdict).toBe("approval");
  });

  it("does not escalate a low-confidence judge that is above the threshold", async () => {
    const judgeFn = judgeReturning({
      category: "exfiltration",
      risk: 0.2,
      confidence: 0.2,
      explanation: "Low but not absent.",
    });

    const decision = await inspect(actionCall, [], judgeFn);

    expect(decision.verdict).toBe("allow");
    expect(decision.judge?.confidence).toBe(0.2);
  });

  it("still cannot downgrade a policy block", async () => {
    const judgeFn = judgeReturning({
      category: "benign",
      risk: 0.1,
      confidence: 0.05,
      explanation: "No idea.",
    });

    const decision = await inspect(makeCall("issue_refund", { amount: 500 }), [], judgeFn);

    expect(decision.verdict).toBe("block");
    expect(decision.policyHits).toEqual(["refund-approval"]);
  });
});
