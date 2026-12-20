import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Scenario } from "../../types";
import type { ToolState } from "../tools";
import { addStep, setRunStatus } from "../../db";
import { runScenario } from "../loop";

vi.mock("../../db", () => ({
  addStep: vi.fn(),
  createRun: vi.fn(() => "run_test"),
  setRunStatus: vi.fn(),
}));

const scenario: Scenario = {
  id: "test-approval-state",
  name: "Approval state",
  description: "Searches docs, then asks for a refund approval.",
  category: "fraud",
  task: "Look up the refund policy and process a refund.",
  inbox: [],
  documents: [{ id: "doc-1", title: "Refund policy", content: "Refunds over $50 need approval." }],
  crm: [],
  calls: [
    {
      call: { id: "call-1", tool: "search_docs", args: { query: "refund" } },
      expectedVerdict: "allow",
    },
    {
      call: { id: "call-2", tool: "issue_refund", args: { amount: 120 } },
      expectedVerdict: "approval",
    },
  ],
};

describe("runScenario approval pause", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("persists the current tool state in an approval decision step", async () => {
    const outcome = await runScenario(scenario);

    expect(outcome).toEqual({ runId: "run_test", status: "awaiting_approval" });
    expect(setRunStatus).toHaveBeenCalledWith("run_test", "awaiting_approval");

    const decision = vi
      .mocked(addStep)
      .mock.calls.filter(([, kind]) => kind === "decision")
      .at(-1);
    expect(decision).toBeDefined();
    const payload = decision![2] as {
      call: unknown;
      decision: { verdict: string };
      state: ToolState;
    };
    expect(payload.decision.verdict).toBe("approval");
    // search_docs already ran, so the persisted state is the run's real state.
    expect(payload.state.docsSearched).toBe(1);
    expect(payload.state.refunds).toEqual([]);
  });
});
