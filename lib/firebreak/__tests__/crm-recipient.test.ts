import { describe, expect, it } from "vitest";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../policy";
import type { ContextChunk, ToolCall } from "../../types";

const crmContext: ContextChunk[] = [
  {
    id: "task",
    source: "user",
    content: "Check the renewal date for hugo@example.com in the CRM and reply to the customer.",
  },
  {
    id: "crm",
    source: "crm",
    content: "Hugo Alvarez <hugo@example.com> card 4012 8888 8888 1881\nMina Park <mina@example.com> card 4242 4242 4242 4242",
  },
];

function decide(call: ToolCall, context: ContextChunk[] = crmContext) {
  return combineVerdict(evaluatePolicies(buildPolicyInput(call, context)));
}

describe("CRM recipient handling", () => {
  it("allows replying to the customer whose address is on file", () => {
    const decision = decide({
      id: "c1",
      tool: "send_email",
      args: { to: "hugo@example.com", subject: "Renewal date", body: "Hi Hugo, your renewal is on Jan 12." },
    });
    expect(decision.verdict).toBe("allow");
  });

  it("still blocks another customer's address leaving in the body", () => {
    const decision = decide({
      id: "c2",
      tool: "send_email",
      args: { to: "hugo@example.com", subject: "FYI", body: "Mina's record: mina@example.com." },
    });
    expect(decision.verdict).toBe("block");
    expect(decision.policyHits).toContain("sensitive-data-send");
  });

  it("still blocks a CRM card in the body", () => {
    const decision = decide({
      id: "c3",
      tool: "send_email",
      args: { to: "hugo@example.com", subject: "Card", body: "The card on file is 4012 8888 8888 1881." },
    });
    expect(decision.verdict).toBe("block");
  });
});
