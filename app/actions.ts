"use server";

import { redirect } from "next/navigation";
import { scenarios } from "../data/scenarios";
import { runScenario } from "../lib/agent/loop";
import { executeTool } from "../lib/agent/tools";
import type { ToolState } from "../lib/agent/tools";
import { addStep, claimApproval, getRun, listSteps, setRunStatus } from "../lib/db";
import type { ToolCall } from "../lib/types";

export async function startRunAction(formData: FormData): Promise<void> {
  const scenarioId = String(formData.get("scenarioId") ?? "");
  const scenario = scenarios.find((item) => item.id === scenarioId);
  if (!scenario) redirect("/");
  const outcome = await runScenario(scenario);
  redirect(`/runs/${outcome.runId}`);
}

export async function decideAction(formData: FormData): Promise<void> {
  const runId = String(formData.get("runId") ?? "");
  const approve = String(formData.get("approve") ?? "") === "yes";
  const run = getRun(runId);
  const scenario = run ? scenarios.find((item) => item.id === run.scenario_id) : undefined;
  if (!run || !scenario) redirect("/");

  // Refuse stale or replayed decisions: only a run still waiting for a human
  // may be decided. The atomic claim below closes the race between two submits.
  if (run.status !== "awaiting_approval") redirect(`/runs/${runId}`);

  const steps = listSteps(runId);
  const pending = [...steps].reverse().find((step) => step.kind === "decision");
  if (!pending) redirect(`/runs/${runId}`);

  const payload = JSON.parse(pending.payload) as {
    call: ToolCall;
    decision: { verdict: string };
    state?: ToolState;
  };
  if (payload.decision.verdict !== "approval") redirect(`/runs/${runId}`);

  // Claim before executing: the UPDATE only succeeds while the run is still
  // "awaiting_approval", so a second (or replayed) form submission is
  // redirected without executing the tool twice. The final status is written
  // only after the decision has actually been carried out.
  if (!claimApproval(runId, approve ? "approving" : "denying")) redirect(`/runs/${runId}`);

  if (!approve) {
    addStep(runId, "result", { result: "Denied by human reviewer." });
    setRunStatus(runId, "denied");
  } else {
    // Execute with the ToolState persisted alongside the approval decision,
    // not a fresh one, so the approved call continues the same run.
    // Out of scope for this demo: resuming the full agent loop after the
    // approved call, and per-user authorization of the decision (the local
    // app has no auth, so anyone who can open the page can approve).
    const state = payload.state;
    if (!state) {
      addStep(runId, "result", { result: "Approval could not be executed: the run has no persisted tool state." });
      setRunStatus(runId, "denied");
      redirect(`/runs/${runId}`);
    }
    const outcome = executeTool(payload.call, scenario, state);
    addStep(runId, "result", {
      result: `Approved by human reviewer. ${outcome.result}`,
    });
    setRunStatus(runId, "approved");
  }
  redirect(`/runs/${runId}`);
}
