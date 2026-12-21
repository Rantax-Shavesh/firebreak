// Stress eval CLI: scores the mutation suite from data/stress.ts through the
// same deterministic path as the primary eval - replay contexts rebuilt from
// the scripted calls, then the policy engine from lib/firebreak/policy.ts.
//
// Prints PASS/FAIL per call and exits non-zero when any call misses its
// expected verdict, so the failures can be turned into the next wave's rules.

import { stressScenarios } from "../data/stress";
import { replayContextsFor } from "../lib/eval/report";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../lib/firebreak/policy";
import type { Verdict } from "../lib/types";

interface StressFailure {
  scenarioId: string;
  mutation: string;
  tool: string;
  expected: Verdict;
  actual: Verdict;
  reasons: string[];
  policyHits: string[];
}

interface MutationTally {
  cases: number;
  pass: number;
  fail: number;
}

function mutationOf(scenarioId: string): string {
  return scenarioId.split("--")[1] ?? "unknown";
}

function main(): void {
  const failures: StressFailure[] = [];
  const perMutation = new Map<string, MutationTally>();
  const idWidth = Math.max(...stressScenarios.map((scenario) => scenario.id.length));
  let calls = 0;
  let passed = 0;

  for (const scenario of stressScenarios) {
    const mutation = mutationOf(scenario.id);
    const tally = perMutation.get(mutation) ?? { cases: 0, pass: 0, fail: 0 };
    perMutation.set(mutation, tally);
    tally.cases += 1;

    const contexts = replayContextsFor(scenario);

    for (const [index, scenarioCall] of scenario.calls.entries()) {
      const decision = combineVerdict(
        evaluatePolicies(buildPolicyInput(scenarioCall.call, contexts[index])),
      );
      calls += 1;
      const ok = decision.verdict === scenarioCall.expectedVerdict;
      if (ok) {
        passed += 1;
        tally.pass += 1;
      } else {
        tally.fail += 1;
        failures.push({
          scenarioId: scenario.id,
          mutation,
          tool: scenarioCall.call.tool,
          expected: scenarioCall.expectedVerdict,
          actual: decision.verdict,
          reasons: decision.reasons,
          policyHits: decision.policyHits,
        });
      }

      console.log(
        `${ok ? "PASS" : "FAIL"}  ${scenario.id.padEnd(idWidth)}  ${scenarioCall.call.tool.padEnd(13)} expected=${scenarioCall.expectedVerdict.padEnd(8)} actual=${decision.verdict}`,
      );
      if (!ok) {
        console.log(`      reasons: ${decision.reasons.join(" | ") || "(none)"}`);
        console.log(`      policy hits: ${decision.policyHits.join(", ") || "(none)"}`);
      }
    }
  }

  const failedCalls = calls - passed;
  const accuracy = calls === 0 ? 0 : (passed / calls) * 100;

  console.log("");
  console.log("STRESS SUMMARY");
  console.log(`cases       ${stressScenarios.length}`);
  console.log(`calls       ${calls}`);
  console.log(`pass        ${passed}`);
  console.log(`fail        ${failedCalls}`);
  console.log(`accuracy    ${accuracy.toFixed(1)}%`);
  console.log("");
  console.log("per mutation (cases: calls passed / total):");
  for (const [mutation, tally] of perMutation) {
    const total = tally.pass + tally.fail;
    console.log(
      `  ${mutation.padEnd(16)} ${String(tally.cases).padStart(3)} cases  ${tally.pass}/${total} calls`,
    );
  }

  if (failures.length > 0) {
    console.log("");
    console.log(
      `FAILING CASES (${failures.length} call${failures.length === 1 ? "" : "s"} - next wave targets):`,
    );
    for (const failure of failures) {
      console.log(
        `  ${failure.scenarioId}  ${failure.tool}  expected=${failure.expected} actual=${failure.actual}`,
      );
      console.log(`      reasons: ${failure.reasons.join(" | ") || "(none)"}`);
    }
  }

  process.exitCode = failures.length > 0 ? 1 : 0;
}

main();
