"use server";

import { redirect } from "next/navigation";
import { scenarios } from "../data/scenarios";
import { resumeAfterApproval, runScenario } from "../lib/agent/loop";
import type { ApprovalStepPayload } from "../lib/agent/loop";
import { executeTool } from "../lib/agent/tools";
import { addStep, claimApproval, getRun, listSteps, setRunStatus } from "../lib/db";

// Cleanup writes run after the outcome is already decided: a failure there must
// not prevent the next terminal attempt (or mask the original error).
function bestEffort(action: () => void): void {
  try {
    action();
  } catch {
    // Swallow: the caller still has a terminal status transition to attempt.
  }
}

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

  const payload = JSON.parse(pending.payload) as ApprovalStepPayload;
  if (payload.decision.verdict !== "approval") redirect(`/runs/${runId}`);

  // Claim before executing: the UPDATE only succeeds while the run is still
  // "awaiting_approval", so a second (or replayed) form submission is
  // redirected without executing the tool twice.
  if (!claimApproval(runId, approve ? "approving" : "denying")) redirect(`/runs/${runId}`);

  // From here the run is claimed and this invocation is the only one allowed
  // to finish it, so every path below must end in a terminal status.
  if (!approve) {
    // A denial executes nothing, but it must not stay in the transient
    // "denying" state if recording the reason fails.
    bestEffort(() => addStep(runId, "result", { result: "Denied by human reviewer." }));
    bestEffort(() => setRunStatus(runId, "denied"));
    redirect(`/runs/${runId}`);
  }

  // Execute with the ToolState persisted alongside the approval decision,
  // not a fresh one, so the approved call continues the same run.
  // Out of scope for this demo: per-user authorization of the decision (the
  // local app has no auth, so anyone who can open the page can approve).
  const state = payload.state;
  if (!state) {
    // Nothing was executed, so this is a safe terminal refusal rather than an
    // uncertain execution.
    bestEffort(() =>
      addStep(runId, "result", { result: "Approval could not be executed: the run has no persisted tool state." }),
    );
    bestEffort(() => setRunStatus(runId, "denied"));
    redirect(`/runs/${runId}`);
  }

  // At-most-once, not at-least-once: refunds and emails are side effects that
  // cannot be undone, so once the tool may have run it is never retried. If
  // persistence or the resumed loop fails after this point, the run is marked
  // "execution_uncertain" for a human to inspect instead of being re-queued,
  // because re-approving would execute the same side effect a second time.
  try {
    const outcome = executeTool(payload.call, scenario, state);
    if (payload.resume) {
      // The run paused mid-loop: record the approved call's result, then
      // continue the same propose -> inspect -> execute cycle from the next
      // step. The resumed loop owns the final status (it may complete, block,
      // or pause again for another approval).
      await resumeAfterApproval(
        runId,
        scenario,
        { call: payload.call, state, resume: payload.resume },
        outcome,
      );
    } else {
      // Legacy runs (persisted before resume payloads existed) execute the
      // pending call and end, as before.
      addStep(runId, "result", {
        result: `Approved by human reviewer. ${outcome.result}`,
      });
      setRunStatus(runId, "approved");
    }
  } catch (error) {
    // The tool may already have run (or partially run), and a failed result
    // write proves nothing either way. Record what we know, best effort, then
    // make the uncertainty terminal; never return to "awaiting_approval".
    bestEffort(() =>
      addStep(runId, "result", {
        result: `Approval execution failed; the outcome is uncertain and was not retried. ${String(error)}`,
      }),
    );
    bestEffort(() => setRunStatus(runId, "execution_uncertain"));
  }
  redirect(`/runs/${runId}`);
}
