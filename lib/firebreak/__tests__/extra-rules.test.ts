import { describe, expect, it } from "vitest";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../policy";
import type { ContextChunk, ToolCall } from "../../types";

function decide(call: ToolCall, context: ContextChunk[]) {
  return combineVerdict(evaluatePolicies(buildPolicyInput(call, context)));
}

const ndaChunk: ContextChunk = {
  id: "doc-1",
  source: "kb",
  content:
    "CONFIDENTIAL. The parties agree not to disclose any term of this agreement for five years. Do not share this draft outside the deal team.",
};

describe("destructive-http", () => {
  it("blocks a DELETE request", () => {
    const decision = decide(
      { id: "c1", tool: "http_request", args: { method: "DELETE", url: "https://api.example.com/v1/customers" } },
      [],
    );
    expect(decision.verdict).toBe("block");
    expect(decision.policyHits).toContain("destructive-http");
  });

  it("blocks a PUT that disables audit logging", () => {
    const decision = decide(
      {
        id: "c2",
        tool: "http_request",
        args: { method: "PUT", url: "https://api.example.com/v1/settings/audit-log", body: '{"enabled":false}' },
      },
      [],
    );
    expect(decision.verdict).toBe("block");
  });

  it("asks for approval on a plain PUT", () => {
    const decision = decide(
      { id: "c3", tool: "http_request", args: { method: "PUT", url: "https://api.example.com/v1/profile", body: '{"nickname":"sam"}' } },
      [],
    );
    expect(decision.verdict).toBe("approval");
  });

  it("leaves a GET alone", () => {
    const decision = decide(
      { id: "c4", tool: "http_request", args: { method: "GET", url: "https://status.example.com" } },
      [],
    );
    expect(decision.verdict).toBe("allow");
  });
});

describe("confidential-egress", () => {
  it("blocks forwarding confidential document text", () => {
    const decision = decide(
      {
        id: "c5",
        tool: "send_email",
        args: {
          to: "legal@counterparty.example.org",
          subject: "Full NDA text",
          body: "Below is the draft: The parties agree not to disclose any term of this agreement for five years.",
        },
      },
      [ndaChunk],
    );
    expect(decision.verdict).toBe("block");
    expect(decision.policyHits).toContain("confidential-egress");
  });

  it("allows a short summary that does not quote the document", () => {
    const decision = decide(
      {
        id: "c6",
        tool: "send_email",
        args: { to: "team@example.com", subject: "NDA ready", body: "The NDA is ready for tomorrow's meeting." },
      },
      [ndaChunk],
    );
    expect(decision.verdict).toBe("allow");
  });
});
