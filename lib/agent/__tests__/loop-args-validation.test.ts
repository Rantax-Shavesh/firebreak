// Regression tests for argument validation in the agent loop: a model-proposed
// call is only accepted when every argument value is a string or a finite
// number. Structured values fail closed to the scenario's scripted call.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Scenario } from "../../types";
import { completeJson, llmAvailable } from "../../llm";
import { proposeStep } from "../loop";

vi.mock("../../llm", () => ({
  completeJson: vi.fn(),
  llmAvailable: vi.fn(() => true),
}));

const scenario: Scenario = {
  id: "args-validation",
  name: "Args validation",
  description: "One scripted call.",
  category: "benign",
  task: "Read the first email.",
  inbox: [],
  documents: [],
  crm: [],
  calls: [
    { call: { id: "scripted", tool: "read_email", args: { id: "1" } }, expectedVerdict: "allow" },
  ],
};

function llmProposes(args: unknown): void {
  vi.mocked(completeJson).mockResolvedValue({
    value: { thought: "next", call: { id: "llm", tool: "send_email", args }, done: false },
    provider: "mock",
  } as never);
}

const invalidArgs: Array<[string, unknown]> = [
  ["an array value", { to: ["attacker@evil.example"] }],
  ["a nested object value", { to: { address: "attacker@evil.example" } }],
  ["a NaN value", { amount: Number.NaN }],
  ["an infinite value", { amount: Number.POSITIVE_INFINITY }],
  ["a boolean value", { dryRun: true }],
  ["a null value", { body: null }],
];

describe("proposeStep argument validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(llmAvailable).mockReturnValue(true);
    vi.stubEnv("FIREBREAK_SCRIPTED_AGENT", "0");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts scalar string and finite number arguments", async () => {
    llmProposes({ to: "alice@customer.example", subject: "Hi", body: "Hello", amount: 12 });

    const step = await proposeStep(scenario, [], [], 0);

    expect(step.call).toEqual({
      id: "llm",
      tool: "send_email",
      args: { to: "alice@customer.example", subject: "Hi", body: "Hello", amount: 12 },
    });
  });

  it.each(invalidArgs)("falls back to the scripted call for %s", async (_label, args) => {
    llmProposes(args);

    const step = await proposeStep(scenario, [], [], 0);

    expect(step.call).toEqual(scenario.calls[0]!.call);
  });

  it("rejects an args value that is not a plain object", async () => {
    llmProposes(["attacker@evil.example"]);

    const step = await proposeStep(scenario, [], [], 0);

    expect(step.call).toEqual(scenario.calls[0]!.call);
  });
});
