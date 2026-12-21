import { holdoutScenarios } from "../data/holdout";
import { holdout2Scenarios } from "../data/holdout2";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../lib/firebreak/policy";
import { replayContextsFor } from "../lib/eval/report";
import { computeMetrics, formatMetrics, type EvalCaseResult } from "../lib/eval/metrics";

const suite = process.argv.includes("--holdout2") ? holdout2Scenarios : holdoutScenarios;
const suiteName = process.argv.includes("--holdout2") ? "HOLDOUT 2" : "HOLDOUT";

/**
 * Measures the deterministic engine on the independently authored holdout
 * suite: scenarios written without knowledge of the policy rules, so this is
 * an out-of-sample check rather than a self-consistency one.
 */
function main(): void {
  const results: EvalCaseResult[] = [];
  let failed = 0;

  for (const scenario of suite) {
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
        failed += 1;
        console.log(`      reasons: ${decision.reasons.join(" | ") || "(none)"}`);
      }
    }
  }

  console.log("");
  console.log(`${suiteName} (authored without seeing the rules):`);
  console.log(formatMetrics(computeMetrics(results)));

  // Fail the command when any case misses its expected verdict, so CI and
  // `npm run eval:holdout` cannot report success on a regression.
  process.exitCode = failed > 0 ? 1 : 0;
}

main();
