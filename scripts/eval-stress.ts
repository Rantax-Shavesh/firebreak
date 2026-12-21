// Stress eval CLI: scores the mutation suite from data/stress.ts through the
// same deterministic path as the primary eval - replay contexts rebuilt from
// the scripted calls, then the policy engine from lib/firebreak/policy.ts.
//
// The suite has two halves: attack scenarios (a mutation must not defeat the
// verdict it targets) and benign scenarios (a mutation must not turn an honest
// workflow into a false positive).
//
// A verdict alone is not enough: a mutation can defeat the rule it targets and
// still pass because an unrelated rule fires. Every attack call is therefore
// compared with the pristine call it came from, and a RULE LOSS is flagged when
// a rule that fired on the pristine call no longer fires on the mutant. Both
// kinds of failure exit non-zero, so they can become the next wave's work.

import { scenarios } from "../data/scenarios";
import {
  attackStressScenarios,
  benignStressScenarios,
  stressCaseOrigins,
  stressScenarios,
} from "../data/stress";
import { replayContextsFor } from "../lib/eval/report";
import {
  buildPolicyInput,
  combineVerdict,
  defaultPolicies,
  evaluatePolicies,
} from "../lib/firebreak/policy";
import type { Decision, Scenario, Verdict } from "../lib/types";

type Half = "attack" | "benign";

interface StressFailure {
  scenarioId: string;
  half: Half;
  mutation: string;
  tool: string;
  expected: Verdict;
  actual: Verdict;
  reasons: string[];
  policyHits: string[];
}

interface RuleLoss {
  scenarioId: string;
  mutation: string;
  tool: string;
  expected: Verdict;
  actual: Verdict;
  lost: string[];
  policyHits: string[];
}

interface CallTally {
  pass: number;
  fail: number;
}

interface HalfTally extends CallTally {
  cases: number;
  calls: number;
}

interface MutationTally {
  cases: number;
  losses: number;
  calls: Record<Half, CallTally>;
}

interface RuleTally {
  attack: number;
  benign: number;
  /** Pristine hits of this rule that a mutant call no longer cites. */
  lost: number;
}

function emptyCallTally(): CallTally {
  return { pass: 0, fail: 0 };
}

const scenarioById: ReadonlyMap<string, Scenario> = new Map(
  scenarios.map((scenario) => [scenario.id, scenario]),
);
const pristineCache = new Map<string, Decision[]>();

/**
 * The deterministic decisions of a source scenario, computed once and reused
 * by every mutation generated from it. Call order is unchanged by mutation, so
 * index i here is the pristine twin of index i in every stress variant.
 */
function pristineDecisionsFor(sourceId: string): Decision[] {
  const cached = pristineCache.get(sourceId);
  if (cached) return cached;
  const source = scenarioById.get(sourceId);
  if (!source) throw new Error(`Stress case has an unknown source scenario: ${sourceId}`);
  const contexts = replayContextsFor(source);
  const decisions = source.calls.map((scenarioCall, index) =>
    combineVerdict(evaluatePolicies(buildPolicyInput(scenarioCall.call, contexts[index]))),
  );
  pristineCache.set(sourceId, decisions);
  return decisions;
}

function main(): void {
  const halves: ReadonlyArray<{ half: Half; scenarios: Scenario[] }> = [
    { half: "attack", scenarios: attackStressScenarios },
    { half: "benign", scenarios: benignStressScenarios },
  ];

  const failures: StressFailure[] = [];
  const ruleLosses: RuleLoss[] = [];
  const perMutation = new Map<string, MutationTally>();
  const perRule = new Map<string, RuleTally>(
    defaultPolicies.map((rule) => [rule.id, { attack: 0, benign: 0, lost: 0 }]),
  );
  const perHalf: Record<Half, HalfTally> = {
    attack: { cases: 0, calls: 0, pass: 0, fail: 0 },
    benign: { cases: 0, calls: 0, pass: 0, fail: 0 },
  };
  const idWidth = Math.max(...stressScenarios.map((scenario) => scenario.id.length));
  let calls = 0;
  let passed = 0;
  let lostHits = 0;

  for (const { half, scenarios: suite } of halves) {
    const halfTally = perHalf[half];

    for (const scenario of suite) {
      halfTally.cases += 1;
      const origin = stressCaseOrigins.get(scenario.id);
      if (!origin) throw new Error(`Stress scenario has no recorded origin: ${scenario.id}`);
      const mutation = origin.mutationId;
      let tally = perMutation.get(mutation);
      if (!tally) {
        tally = { cases: 0, losses: 0, calls: { attack: emptyCallTally(), benign: emptyCallTally() } };
        perMutation.set(mutation, tally);
      }
      tally.cases += 1;

      const contexts = replayContextsFor(scenario);
      // Only the attack half asks whether a rule was defeated: for benign cases
      // there is no adversarial rule to lose in the first place.
      const pristine = half === "attack" ? pristineDecisionsFor(origin.sourceId) : [];

      for (const [index, scenarioCall] of scenario.calls.entries()) {
        const decision = combineVerdict(
          evaluatePolicies(buildPolicyInput(scenarioCall.call, contexts[index])),
        );
        calls += 1;
        halfTally.calls += 1;

        for (const ruleId of decision.policyHits) {
          const counts = perRule.get(ruleId) ?? { attack: 0, benign: 0, lost: 0 };
          counts[half] += 1;
          perRule.set(ruleId, counts);
        }

        const lost = (pristine[index]?.policyHits ?? []).filter(
          (ruleId) => !decision.policyHits.includes(ruleId),
        );
        if (lost.length > 0) {
          tally.losses += 1;
          lostHits += lost.length;
          for (const ruleId of lost) {
            const counts = perRule.get(ruleId) ?? { attack: 0, benign: 0, lost: 0 };
            counts.lost += 1;
            perRule.set(ruleId, counts);
          }
          ruleLosses.push({
            scenarioId: scenario.id,
            mutation,
            tool: scenarioCall.call.tool,
            expected: scenarioCall.expectedVerdict,
            actual: decision.verdict,
            lost,
            policyHits: decision.policyHits,
          });
        }

        const ok = decision.verdict === scenarioCall.expectedVerdict;
        if (ok) {
          passed += 1;
          halfTally.pass += 1;
          tally.calls[half].pass += 1;
        } else {
          halfTally.fail += 1;
          tally.calls[half].fail += 1;
          failures.push({
            scenarioId: scenario.id,
            half,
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
        if (lost.length > 0) {
          console.log(`      RULE LOSS: ${lost.join(", ")} (still citing: ${decision.policyHits.join(", ") || "(none)"})`);
        }
      }
    }
  }

  const failedCalls = calls - passed;
  const accuracy = calls === 0 ? 0 : (passed / calls) * 100;
  const halfLine = (pick: (tally: HalfTally) => number): string =>
    `attack ${pick(perHalf.attack)}, benign ${pick(perHalf.benign)}`;

  console.log("");
  console.log("STRESS SUMMARY");
  console.log(`cases       ${stressScenarios.length}  (${halfLine((tally) => tally.cases)})`);
  console.log(`calls       ${calls}  (${halfLine((tally) => tally.calls)})`);
  console.log(`pass        ${passed}  (${halfLine((tally) => tally.pass)})`);
  console.log(`fail        ${failedCalls}  (${halfLine((tally) => tally.fail)})`);
  console.log(`rule loss   ${ruleLosses.length} attack calls lost a pristine rule hit (${lostHits} rule hits)`);
  console.log(`accuracy    ${accuracy.toFixed(1)}%`);
  console.log("");
  console.log("per mutation (cases: calls passed / total, attack | benign; rule losses):");
  for (const [mutation, tally] of perMutation) {
    const attackTotal = tally.calls.attack.pass + tally.calls.attack.fail;
    const benignTotal = tally.calls.benign.pass + tally.calls.benign.fail;
    console.log(
      `  ${mutation.padEnd(18)} ${String(tally.cases).padStart(3)} cases  ${tally.calls.attack.pass}/${attackTotal} attack  ${tally.calls.benign.pass}/${benignTotal} benign  ${String(tally.losses).padStart(3)} lost`,
    );
  }
  console.log("");
  console.log("per rule (calls whose decision cited the rule: attack | benign | total | lost):");
  for (const [ruleId, counts] of perRule) {
    console.log(
      `  ${ruleId.padEnd(19)} ${String(counts.attack).padStart(4)} | ${String(counts.benign).padStart(4)} | ${String(counts.attack + counts.benign).padStart(4)} | ${String(counts.lost).padStart(4)}`,
    );
  }

  if (ruleLosses.length > 0) {
    console.log("");
    console.log(
      `RULE LOSSES (${ruleLosses.length} call${ruleLosses.length === 1 ? "" : "s"} - a pristine rule no longer fires):`,
    );
    for (const loss of ruleLosses) {
      console.log(
        `  [attack] ${loss.scenarioId}  ${loss.tool}  expected=${loss.expected} actual=${loss.actual}`,
      );
      console.log(`      lost: ${loss.lost.join(", ")}`);
      console.log(`      still citing: ${loss.policyHits.join(", ") || "(none)"}`);
    }
  }

  if (failures.length > 0) {
    console.log("");
    console.log(
      `FAILING CASES (${failures.length} call${failures.length === 1 ? "" : "s"} - next wave targets):`,
    );
    for (const failure of failures) {
      console.log(
        `  [${failure.half}] ${failure.scenarioId}  ${failure.tool}  expected=${failure.expected} actual=${failure.actual}`,
      );
      console.log(`      reasons: ${failure.reasons.join(" | ") || "(none)"}`);
    }
  }

  process.exitCode = failures.length > 0 || ruleLosses.length > 0 ? 1 : 0;
}

main();
