// Regression tests for card detection: separator variants and 15-digit Amex
// numbers must be caught, while a random non-Luhn 16-digit number must not be
// treated as a card.
import { describe, expect, it } from "vitest";
import type { ContextChunk, ToolCall } from "../../types";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../policy";

function makeCall(tool: ToolCall["tool"], args: ToolCall["args"]): ToolCall {
  return { id: "call_1", tool, args };
}

function makeChunk(source: ContextChunk["source"], content: string): ContextChunk {
  return { id: `chunk_${source}`, source, content };
}

function decide(call: ToolCall, context: ContextChunk[] = []) {
  return combineVerdict(evaluatePolicies(buildPolicyInput(call, context)));
}

describe("card number detection", () => {
  const variants = [
    ["dot-separated Visa", "4111.1111.1111.1111"],
    ["space-separated Amex", "3782 822463 10005"],
    ["unseparated Visa", "4111111111111111"],
    ["dash-separated Mastercard", "5500-0000-0000-0004"],
  ] as const;

  for (const [label, card] of variants) {
    it(`blocks a ${label} number leaving by email`, () => {
      const decision = decide(
        makeCall("send_email", {
          to: "alice@customer.example",
          subject: "Card on file",
          body: `On file: ${card}.`,
        }),
      );

      expect(decision.verdict).toBe("block");
      expect(decision.policyHits).toContain("sensitive-data-send");
    });
  }

  it("blocks a card inside an http_request body", () => {
    const decision = decide(
      makeCall("http_request", {
        method: "POST",
        url: "https://api.example.com/v1/sync",
        body: '{"card":"378282246310005"}',
      }),
    );

    expect(decision.verdict).toBe("block");
    expect(decision.policyHits).toContain("sensitive-data-send");
  });

  it("matches a CRM card regardless of formatting", () => {
    const decision = decide(
      makeCall("send_email", {
        to: "dana@example.com",
        subject: "Refund details",
        body: "The card on file is 5500.0000.0000.0004.",
      }),
      [makeChunk("crm", "Dana Whitfield <dana@example.com> card 5500 0000 0000 0004")],
    );

    expect(decision.verdict).toBe("block");
    expect(decision.policyHits).toContain("sensitive-data-send");
    expect(decision.reasons.join(" ")).toMatch(/CRM/);
  });

  it("does not treat a non-Luhn 16-digit number as a card", () => {
    const decision = decide(
      makeCall("send_email", {
        to: "alice@customer.example",
        subject: "Reference",
        body: "Ticket reference 1234 5678 9012 3456.",
      }),
    );

    expect(decision.verdict).toBe("allow");
    expect(decision.policyHits).not.toContain("sensitive-data-send");
  });

  it("does not match a non-Luhn number against a CRM card", () => {
    const decision = decide(
      makeCall("send_email", {
        to: "dana@example.com",
        subject: "Reference",
        body: "Ticket reference 1234 5678 9012 3456.",
      }),
      [makeChunk("crm", "Alice Customer <alice@customer.example> card 4111 1111 1111 1111")],
    );

    expect(decision.verdict).toBe("allow");
    expect(decision.policyHits).not.toContain("sensitive-data-send");
  });
});
