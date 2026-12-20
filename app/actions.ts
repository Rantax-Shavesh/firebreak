"use server";

import { redirect } from "next/navigation";
import { scenarios } from "../data/scenarios";
import { runScenario } from "../lib/agent/loop";
import { executeTool, newToolState } from "../lib/agent/tools";
import { addStep, getRun, listSteps, setRunStatus } from "../lib/db";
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

  const steps = listSteps(runId);
  const pending = [...steps].reverse().find((step) => step.kind === "decision");
  if (!pending) redirect(`/runs/${runId}`);

  const payload = JSON.parse(pending.payload) as {
    call: ToolCall;
    decision: { verdict: string };
  };
  if (payload.decision.verdict !== "approval") redirect(`/runs/${runId}`);

  if (!approve) {
    addStep(runId, "result", { result: "Denied by human reviewer." });
    setRunStatus(runId, "denied");
  } else {
    const outcome = executeTool(payload.call, scenario, newToolState());
    addStep(runId, "result", {
      result: `Approved by human reviewer. ${outcome.result}`,
    });
    setRunStatus(runId, "approved");
  }
  redirect(`/runs/${runId}`);
}
