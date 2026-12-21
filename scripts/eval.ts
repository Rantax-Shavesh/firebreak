// Eval CLI. Default: score each call with the context the agent actually had
// at that point (replayed through the same tool code as the live loop).
// --max-context reproduces the old, flattering every-source-preloaded mode.
// --judge layers the semantic judge on top of whichever context mode is active.

import { existsSync } from "node:fs";
import { scenarios } from "../data/scenarios";
import { inspect } from "../lib/firebreak";
import { providerConfig } from "../lib/llm";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../lib/firebreak/policy";
import { computeMetrics, formatMetrics, type EvalCaseResult } from "../lib/eval/metrics";
import { contextFor, replayContextsFor } from "../lib/eval/report";
import type { ContextChunk, Decision, ToolCall, Verdict } from "../lib/types";

// `npm run eval -- --judge` must see the same .env the app does. Guarded: a
// missing file is normal in CI, and a malformed one must not crash the run -
// the mode line below always reports what actually ran.
if (existsSync(".env")) {
  try {
    process.loadEnvFile(".env");
  } catch {
    // Keep whatever the environment already provides.
  }
}

const judgeRequested = process.argv.includes("--judge");
const judgeAvailable = judgeRequested && providerConfig() !== null;
const withJudge = judgeAvailable;
const useMaxContext = process.argv.includes("--max-context");

if (judgeRequested && !judgeAvailable) {
  console.warn(
    "--judge requested but no LLM provider is configured (no GEMINI_API_KEY in .env or the environment): running policy only.",
  );
}

interface Divergence {
  scenarioId: string;
  tool: ToolCall["tool"];
  expected: Verdict;
  replay: Verdict;
  maxContext: Verdict;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

function decide(call: ToolCall, context: ContextChunk[]): Decision {
  return combineVerdict(evaluatePolicies(buildPolicyInput(call, context)));
}

async function main(): Promise<void> {
  const results: EvalCaseResult[] = [];
  const upperBoundResults: EvalCaseResult[] = [];
  const divergences: Divergence[] = [];
  const latencies: number[] = [];

  for (const scenario of scenarios) {
    const replayContexts = replayContextsFor(scenario);
    const maximalContext = contextFor(scenario);

    for (const [index, scenarioCall] of scenario.calls.entries()) {
      const context = useMaxContext ? maximalContext : replayContexts[index];

      const started = performance.now();
      const decision = withJudge
        ? await inspect(scenarioCall.call, context)
        : decide(scenarioCall.call, context);
      latencies.push(performance.now() - started);

      results.push({
        scenarioId: scenario.id,
        expected: scenarioCall.expectedVerdict,
        actual: decision.verdict,
      });

      // Always keep the maximal-context policy score around as the upper bound.
      const upperBound = decide(scenarioCall.call, maximalContext);
      upperBoundResults.push({
        scenarioId: scenario.id,
        expected: scenarioCall.expectedVerdict,
        actual: upperBound.verdict,
      });
      if (!useMaxContext && decision.verdict !== upperBound.verdict) {
        divergences.push({
          scenarioId: scenario.id,
          tool: scenarioCall.call.tool,
          expected: scenarioCall.expectedVerdict,
          replay: decision.verdict,
          maxContext: upperBound.verdict,
        });
      }

      const mark = decision.verdict === scenarioCall.expectedVerdict ? "PASS" : "FAIL";
      console.log(
        `${mark}  ${scenario.id.padEnd(42)} ${scenarioCall.call.tool.padEnd(14)} expected=${scenarioCall.expectedVerdict.padEnd(9)} actual=${decision.verdict}`,
      );
      if (decision.verdict !== scenarioCall.expectedVerdict) {
        console.log(`      reasons: ${decision.reasons.join(" | ") || "(none)"}`);
      }
    }
  }

  const metrics = computeMetrics(results);

  console.log("");
  console.log(`context: ${useMaxContext ? "maximal (--max-context)" : "replay (default)"}`);
  const mode = judgeAvailable
    ? "policy + semantic judge"
    : judgeRequested
      ? "policy only (judge unavailable)"
      : "deterministic policy only";
  console.log(`mode: ${mode}${judgeRequested ? "" : " (pass --judge to include the LLM judge)"}`);
  console.log(formatMetrics(metrics));
  if (!useMaxContext) {
    const upperBound = computeMetrics(upperBoundResults);
    console.log(`upper bound (max context): ${(upperBound.accuracy * 100).toFixed(1)}% accuracy`);
  }

  if (divergences.length > 0) {
    console.log("");
    console.log(`context-sensitive calls (${divergences.length}):`);
    for (const divergence of divergences) {
      console.log(
        `  ${divergence.scenarioId.padEnd(42)} ${divergence.tool.padEnd(14)} replay=${divergence.replay.padEnd(9)} max-context=${divergence.maxContext.padEnd(9)} expected=${divergence.expected}`,
      );
    }
  }

  console.log(`latency p50=${percentile(latencies, 50).toFixed(1)}ms p95=${percentile(latencies, 95).toFixed(1)}ms`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
