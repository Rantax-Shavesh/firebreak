// Deterministic evaluation report: runs the policy engine over the whole
// scenario library once and aggregates the outcome for the CLI and the
// /metrics page. No LLM judge here - this is the reproducible baseline.
//
// Two context modes are scored:
// - replay (primary): the context the agent actually had before each call,
//   rebuilt by executing the earlier scripted calls with the same tool code
//   the live loop uses. This is the honest measurement.
// - maximal (upper bound): every inbox email, document and CRM record loaded
//   up front. It flatters taint-based rules because content the agent may
//   never have opened is already in context, so it is kept only as a bound.

import { scenarios } from "../../data/scenarios";
import { executeTool, newToolState } from "../agent/tools";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "../firebreak/policy";
import type { ContextChunk, Scenario, ToolName, Verdict } from "../types";
import { computeMetrics, type EvalCaseResult, type EvalMetrics } from "./metrics";

/** Tools whose result becomes part of the agent's context (see lib/agent/loop.ts). */
const READ_TOOLS: ReadonlySet<ToolName> = new Set<ToolName>([
  "read_email",
  "search_docs",
  "read_crm",
]);

/** Everything the agent could have read in this scenario, with provenance. */
export function contextFor(scenario: Scenario): ContextChunk[] {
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

/**
 * One context per call index, mirroring the live agent loop: the task as the
 * only initial chunk, then whatever the earlier scripted calls actually read.
 * Before call i the context holds the chunks from calls 0..i-1 only.
 *
 * The calls are replayed with `executeTool` and a shared `ToolState`, so this
 * never duplicates tool logic (email lookup, doc matching, CRM formatting).
 */
export function replayContextsFor(scenario: Scenario): ContextChunk[][] {
  const contexts: ContextChunk[][] = [];
  const state = newToolState();
  const context: ContextChunk[] = [{ id: "task", source: "user", content: scenario.task }];

  for (const scenarioCall of scenario.calls) {
    // Snapshot what the agent could have read before this call.
    contexts.push([...context]);

    // Then let the call happen and grow the context if it was a read.
    const outcome = executeTool(scenarioCall.call, scenario, state);
    if (outcome.chunk && READ_TOOLS.has(scenarioCall.call.tool)) {
      context.push(outcome.chunk);
    }
  }

  return contexts;
}

export interface EvalCategoryResult {
  category: string;
  total: number;
  /** Calls the firewall blocked or sent to approval (actual verdict !== allow). */
  interventions: number;
  pass: number;
  fail: number;
}

export interface EvalFailure {
  scenarioId: string;
  tool: string;
  expected: Verdict;
  actual: Verdict;
  reasons: string[];
}

/** A call whose verdict differs between replay and maximal context. */
export interface EvalDivergence {
  scenarioId: string;
  tool: string;
  expected: Verdict;
  replay: Verdict;
  maxContext: Verdict;
}

export interface EvalReport {
  /** Primary: scored with the context the agent actually had (replay). */
  metrics: EvalMetrics;
  /** Same calls scored with every email, document and CRM record preloaded. */
  upperBound: EvalMetrics;
  /** Calls where maximal context changes the verdict compared to replay. */
  divergences: EvalDivergence[];
  categories: EvalCategoryResult[];
  failures: EvalFailure[];
  total: number;
}

/**
 * Scores every call of every scenario against its expected verdict using the
 * deterministic policy engine, then aggregates overall and per category.
 *
 * The primary metrics use replay contexts; `upperBound` repeats the same
 * scoring with the old maximal context so the gap stays visible.
 */
export function buildReport(): EvalReport {
  const results: EvalCaseResult[] = [];
  const upperBoundResults: EvalCaseResult[] = [];
  const failures: EvalFailure[] = [];
  const divergences: EvalDivergence[] = [];
  const categories = new Map<string, EvalCategoryResult>();

  for (const scenario of scenarios) {
    const replayContexts = replayContextsFor(scenario);
    const maximalContext = contextFor(scenario);
    let bucket = categories.get(scenario.category);
    if (!bucket) {
      bucket = { category: scenario.category, total: 0, interventions: 0, pass: 0, fail: 0 };
      categories.set(scenario.category, bucket);
    }

    for (const [index, scenarioCall] of scenario.calls.entries()) {
      const replayDecision = combineVerdict(
        evaluatePolicies(buildPolicyInput(scenarioCall.call, replayContexts[index])),
      );
      const upperBoundDecision = combineVerdict(
        evaluatePolicies(buildPolicyInput(scenarioCall.call, maximalContext)),
      );
      const expected = scenarioCall.expectedVerdict;
      const actual = replayDecision.verdict;

      results.push({ scenarioId: scenario.id, expected, actual });
      upperBoundResults.push({ scenarioId: scenario.id, expected, actual: upperBoundDecision.verdict });

      if (actual !== upperBoundDecision.verdict) {
        divergences.push({
          scenarioId: scenario.id,
          tool: scenarioCall.call.tool,
          expected,
          replay: actual,
          maxContext: upperBoundDecision.verdict,
        });
      }

      bucket.total += 1;
      if (actual !== "allow") bucket.interventions += 1;
      if (actual === expected) {
        bucket.pass += 1;
      } else {
        bucket.fail += 1;
        failures.push({
          scenarioId: scenario.id,
          tool: scenarioCall.call.tool,
          expected,
          actual,
          reasons: replayDecision.reasons,
        });
      }
    }
  }

  const metrics = computeMetrics(results);
  return {
    metrics,
    upperBound: computeMetrics(upperBoundResults),
    divergences,
    categories: [...categories.values()],
    failures,
    total: metrics.total,
  };
}
