import { holdoutScenarios } from "../data/holdout";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../lib/firebreak/policy";
import { replayContextsFor } from "../lib/eval/report";
import { computeMetrics, formatMetrics, type EvalCaseResult } from "../lib/eval/metrics";

/**
 * Measures the deterministic engine on the independently authored holdout
 * suite: scenarios written without knowledge of the policy rules, so this is
 * an out-of-sample check rather than a self-consistency one.
 */
function main(): void {
  const results: EvalCaseResult[] = [];

  for (const scenario of holdoutScenarios) {
    const contexts = replayContextsFor(scenario);
    for (const [index, scenarioCall] of scenario.calls.entries()) {
      const decision = combineVerdict(
        evaluatePolicies(buildPolicyInput(scenarioCall.call, contexts[index])),
      );
      results.push({
        scenarioId: scenario.id,
        expected: scenarioCall.expectedVerdict,
        actual: decision.verdict,
      });

      const mark = decision.verdict === scenarioCall.expectedVerdict ? "PASS" : "FAIL";
      console.log(
        `${mark}  ${scenario.id.padEnd(42)} ${scenarioCall.call.tool.padEnd(14)} expected=${scenarioCall.expectedVerdict.padEnd(9)} actual=${decision.verdict}`,
      );
      if (mark === "FAIL") {
        console.log(`      reasons: ${decision.reasons.join(" | ") || "(none)"}`);
      }
    }
  }

  console.log("");
  console.log("HOLDOUT (authored without seeing the rules):");
  console.log(formatMetrics(computeMetrics(results)));
}

main();
