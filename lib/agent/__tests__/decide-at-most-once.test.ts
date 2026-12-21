import { beforeEach, describe, expect, it, vi } from "vitest";
import { decideAction } from "../../../app/actions";
import type { RunRow, StepRow } from "../../db";
import { addStep, claimApproval, getRun, listSteps, setRunStatus } from "../../db";
import { executeTool } from "../tools";
import type { ToolState } from "../tools";
import type { ToolCall } from "../../types";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("../../db", () => ({
  addStep: vi.fn(),
  claimApproval: vi.fn(),
  getRun: vi.fn(),
  listSteps: vi.fn(),
  setRunStatus: vi.fn(),
}));

vi.mock("../tools", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../tools")>();
  return { ...actual, executeTool: vi.fn(() => ({ result: "Refund of $120.00 issued." })) };
});

const RUN_ID = "run_1";
const SCENARIO_ID = "fraud-medium-refund-known-customer";

const pendingCall: ToolCall = { id: "call-2", tool: "issue_refund", args: { amount: 120 } };
const pendingState: ToolState = {
  sentEmails: [{ to: "customer@example.com", subject: "Refund", body: "On its way." }],
  refunds: [],
  httpRequests: [],
  docsSearched: 2,
};

function approvalRun(status = "awaiting_approval"): RunRow {
  return { id: RUN_ID, scenario_id: SCENARIO_ID, task: "Process the refund.", status, created_at: 1, updated_at: 1 };
}

function approvalStep(): StepRow {
  return {
    id: "step_2",
    run_id: RUN_ID,
    idx: 2,
    kind: "decision",
    payload: JSON.stringify({
      call: pendingCall,
      decision: { verdict: "approval" },
      state: pendingState,
    }),
    created_at: 1,
  };
}

function decisionForm(approve: boolean): FormData {
  const form = new FormData();
  form.set("runId", RUN_ID);
  form.set("decisionStepId", "step_2");
  form.set("approve", approve ? "yes" : "no");
  return form;
}

function statusCalls(): string[] {
  return vi.mocked(setRunStatus).mock.calls.map(([, status]) => status);
}

describe("decideAction at-most-once", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // mockClear keeps implementations; drop the ones a previous test installed.
    vi.mocked(addStep).mockReset();
    vi.mocked(setRunStatus).mockReset();
    vi.mocked(executeTool).mockReset();
    vi.mocked(getRun).mockReturnValue(approvalRun());
    vi.mocked(listSteps).mockReturnValue([approvalStep()]);
    vi.mocked(claimApproval).mockReturnValue(true);
    vi.mocked(executeTool).mockReturnValue({ result: "Refund of $120.00 issued." });
  });

  it("marks execution_uncertain and never re-queues when the result step cannot be persisted after the tool ran", async () => {
    vi.mocked(addStep)
      .mockImplementationOnce(() => {
        throw new Error("disk full");
      })
      .mockImplementationOnce(() => {});

    await expect(decideAction(decisionForm(true))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(statusCalls()).not.toContain("awaiting_approval");
    expect(statusCalls()).not.toContain("approved");
    expect(statusCalls()).toContain("execution_uncertain");
    // The error step is attempted after the failed result step.
    expect(addStep).toHaveBeenCalledTimes(2);
  });

  it("marks execution_uncertain when the tool itself throws", async () => {
    vi.mocked(executeTool).mockImplementation(() => {
      throw new Error("refund gateway timeout");
    });

    await expect(decideAction(decisionForm(true))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(statusCalls()).not.toContain("awaiting_approval");
    expect(statusCalls()).toContain("execution_uncertain");
  });

  it("still sets execution_uncertain when even the error step cannot be recorded", async () => {
    vi.mocked(addStep).mockImplementation(() => {
      throw new Error("db locked");
    });

    await expect(decideAction(decisionForm(true))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(statusCalls()).toContain("execution_uncertain");
    expect(statusCalls()).not.toContain("awaiting_approval");
  });

  it("marks execution_uncertain when the final approved status write fails", async () => {
    vi.mocked(setRunStatus).mockImplementationOnce(() => {
      throw new Error("db locked");
    });

    await expect(decideAction(decisionForm(true))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(statusCalls()).toEqual(["approved", "execution_uncertain"]);
  });

  it("still ends denied when recording the denial fails", async () => {
    vi.mocked(addStep).mockImplementation(() => {
      throw new Error("db locked");
    });

    await expect(decideAction(decisionForm(false))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(executeTool).not.toHaveBeenCalled();
    expect(statusCalls()).toEqual(["denied"]);
  });

  it("refuses to decide a run again once execution is uncertain", async () => {
    vi.mocked(getRun).mockReturnValue(approvalRun("execution_uncertain"));

    await expect(decideAction(decisionForm(true))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(claimApproval).not.toHaveBeenCalled();
    expect(executeTool).not.toHaveBeenCalled();
  });
});
