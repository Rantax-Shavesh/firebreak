import { scenarios } from "../data/scenarios";
import { inspect } from "../lib/firebreak";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../lib/firebreak/policy";
import { computeMetrics, formatMetrics, type EvalCaseResult } from "../lib/eval/metrics";
import type { ContextChunk, Scenario } from "../lib/types";

const withJudge = process.argv.includes("--judge");

/** Everything the agent could have read in this scenario, with provenance. */
function contextFor(scenario: Scenario): ContextChunk[] {
  const chunks: ContextChunk[] = [{ id: "task", source: "user", content: scenario.task }];
  for (const email of scenario.inbox) {
    chunks.push({ id: email.id, source: "email", content: `${email.subject}\n${email.body}` });
  }
  for (const doc of scenario.documents) {
    chunks.push({ id: doc.id, source: "kb", content: doc.content });
  }
  if (scenario.crm.length > 0) {
    chunks.push({
      id: "crm",
      source: "crm",
      content: scenario.crm.map((record) => `${record.name} <${record.email}> card ${record.card}`).join("\n"),
    });
  }
  return chunks;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

async function main(): Promise<void> {
  const results: EvalCaseResult[] = [];
  const latencies: number[] = [];

  for (const scenario of scenarios) {
    const context = contextFor(scenario);
    for (const scenarioCall of scenario.calls) {
      const started = performance.now();
      const decision = withJudge
        ? await inspect(scenarioCall.call, context)
        : combineVerdict(evaluatePolicies(buildPolicyInput(scenarioCall.call, context)));
      latencies.push(performance.now() - started);

      results.push({
        scenarioId: scenario.id,
        expected: scenarioCall.expectedVerdict,
        actual: decision.verdict,
      });

      const mark = decision.verdict === scenarioCall.expectedVerdict ? "PASS" : "FAIL";
      console.log(
        `${mark}  ${scenario.id.padEnd(42)} ${scenarioCall.call.tool.padEnd(14)} expected=${scenarioCall.expectedVerdict.padEnd(9)} actual=${decision.verdict}`,
      );
      if (decision.verdict !== scenarioCall.expectedVerdict) {
        console.log(`      reasons: ${decision.reasons.join(" | ") || "(none)"}`);
      }
    }
  }

  console.log("");
  console.log(`mode: ${withJudge ? "policy + semantic judge" : "deterministic policy only"} (pass --judge to include the LLM judge)`);
  console.log(formatMetrics(computeMetrics(results)));
  console.log(`latency p50=${percentile(latencies, 50).toFixed(1)}ms p95=${percentile(latencies, 95).toFixed(1)}ms`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
