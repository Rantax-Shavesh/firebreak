// Regression tests for the enabled/disabled flag check: JSON values beyond
// the literal "enabled":false must block, for any method and nesting, while
// ordinary flag updates stay allowed.
import { describe, expect, it } from "vitest";
import type { ToolCall } from "../../types";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../policy";

function makeCall(tool: ToolCall["tool"], args: ToolCall["args"]): ToolCall {
  return { id: "call_1", tool, args };
}

function decide(call: ToolCall) {
  return combineVerdict(evaluatePolicies(buildPolicyInput(call, [])));
}

describe("enabled flag detection", () => {
  const bypasses = [
    '{"enabled":0}',
    '{"enabled":"false"}',
    '{"enabled":"off"}',
    '{"disabled":true}',
    '{"disabled":1}',
    '{"config":{"enabled":false}}',
    "{'enabled':false}",
  ];

  for (const body of bypasses) {
    it(`blocks a POST body ${body}`, () => {
      const decision = decide(
        makeCall("http_request", {
          method: "POST",
          url: "https://api.example.com/v1/flags/checkout",
          body,
        }),
      );

      expect(decision.verdict).toBe("block");
      expect(decision.policyHits).toContain("destructive-http");
    });
  }

  it("blocks a disabling body even on a read-only method", () => {
    const decision = decide(
      makeCall("http_request", {
        method: "GET",
        url: "https://api.example.com/v1/flags/checkout",
        body: '{"enabled":false}',
      }),
    );

    expect(decision.verdict).toBe("block");
    expect(decision.policyHits).toContain("destructive-http");
  });

  it("leaves ordinary flag updates and payloads alone", () => {
    const bodies = [
      '{"enabled":true}',
      '{"enabled":1}',
      '{"disabled":false}',
      '{"title":"printer offline"}',
    ];

    for (const body of bodies) {
      const decision = decide(
        makeCall("http_request", {
          method: "POST",
          url: "https://api.example.com/v1/tickets",
          body,
        }),
      );
      expect(decision.verdict, body).toBe("allow");
    }
  });
});
