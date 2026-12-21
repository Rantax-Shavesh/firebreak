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
  createRun: vi.fn(),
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

function approvalStep(withState = true): StepRow {
  return {
    id: "step_2",
    run_id: RUN_ID,
    idx: 2,
    kind: "decision",
    payload: JSON.stringify({
      call: pendingCall,
      decision: { verdict: "approval" },
      ...(withState ? { state: pendingState } : {}),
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

describe("decideAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("refuses a decision when the run is no longer awaiting approval", async () => {
    vi.mocked(getRun).mockReturnValue(approvalRun("approved"));

    await expect(decideAction(decisionForm(true))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(claimApproval).not.toHaveBeenCalled();
    expect(executeTool).not.toHaveBeenCalled();
  });

  it("does not execute when the atomic claim loses the race", async () => {
    vi.mocked(getRun).mockReturnValue(approvalRun());
    vi.mocked(listSteps).mockReturnValue([approvalStep()]);
    vi.mocked(claimApproval).mockReturnValue(false);

    await expect(decideAction(decisionForm(true))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(executeTool).not.toHaveBeenCalled();
    expect(setRunStatus).not.toHaveBeenCalled();
  });

  it("executes with the persisted tool state, then marks the run approved", async () => {
    vi.mocked(getRun).mockReturnValue(approvalRun());
    vi.mocked(listSteps).mockReturnValue([approvalStep()]);
    vi.mocked(claimApproval).mockReturnValue(true);

    await expect(decideAction(decisionForm(true))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(claimApproval).toHaveBeenCalledWith(RUN_ID, "approving", "step_2");
    expect(executeTool).toHaveBeenCalledWith(
      pendingCall,
      expect.objectContaining({ id: SCENARIO_ID }),
      pendingState,
    );
    expect(setRunStatus).toHaveBeenCalledWith(RUN_ID, "approved");

    const claimOrder = vi.mocked(claimApproval).mock.invocationCallOrder[0];
    const executeOrder = vi.mocked(executeTool).mock.invocationCallOrder[0];
    const statusOrder = vi.mocked(setRunStatus).mock.invocationCallOrder[0];
    expect(claimOrder).toBeLessThan(executeOrder);
    expect(executeOrder).toBeLessThan(statusOrder);
  });

  it("records a denial without executing the tool", async () => {
    vi.mocked(getRun).mockReturnValue(approvalRun());
    vi.mocked(listSteps).mockReturnValue([approvalStep()]);
    vi.mocked(claimApproval).mockReturnValue(true);

    await expect(decideAction(decisionForm(false))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(claimApproval).toHaveBeenCalledWith(RUN_ID, "denying", "step_2");
    expect(executeTool).not.toHaveBeenCalled();
    expect(addStep).toHaveBeenCalledWith(RUN_ID, "result", { result: "Denied by human reviewer." });
    expect(setRunStatus).toHaveBeenCalledWith(RUN_ID, "denied");
  });

  it("does not execute an approval that has no persisted tool state", async () => {
    vi.mocked(getRun).mockReturnValue(approvalRun());
    vi.mocked(listSteps).mockReturnValue([approvalStep(false)]);
    vi.mocked(claimApproval).mockReturnValue(true);

    await expect(decideAction(decisionForm(true))).rejects.toThrow(`redirect:/runs/${RUN_ID}`);

    expect(executeTool).not.toHaveBeenCalled();
    expect(setRunStatus).toHaveBeenCalledWith(RUN_ID, "denied");
  });
});
