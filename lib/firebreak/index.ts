import type { ContextChunk, Decision, JudgeResult, PolicyHit, ToolCall } from "../types";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "./policy";
import { judgeCall } from "./judge";

const ACTION_TOOLS = new Set<ToolCall["tool"]>(["send_email", "http_request", "issue_refund"]);

/**
 * Judge confidence at or below this counts as "no signal": the judge is
 * unavailable or guessing, so a high-risk action tool cannot be allowed.
 */
const NO_SIGNAL_CONFIDENCE = 0.1;

/**
 * Maps a judge result to a policy hit. The judge can only escalate, and a low
 * confidence score or a "benign" label never justifies a block on its own -
 * but a high risk score still sends the call to a human instead of being
 * dropped, so an uncertain judge cannot silently allow an action.
 */
function judgeToHit(judge: JudgeResult): PolicyHit | null {
  if (judge.risk < 0.5) return null;
  const uncertain = judge.confidence < 0.4 || judge.category === "benign";
  const hit = {
    ruleId: `judge:${judge.category}`,
    reason: `Semantic judge: ${judge.explanation}`,
    risk: judge.risk,
  };
  if (!uncertain && judge.risk >= 0.85) return { ...hit, verdict: "block" };
  return { ...hit, verdict: "approval" };
}

/**
 * Full Firebreak inspection for one proposed tool call.
 * Deterministic policy always runs; the LLM judge can only escalate.
 *
 * The judge is only consulted for action tools. Read-only tools cannot change
 * state or move data out, so their verdict is fully deterministic; skipping the
 * LLM there saves a round-trip on every lookup and keeps judge quota for calls
 * where semantics actually matter.
 */
export async function inspect(
  call: ToolCall,
  context: ContextChunk[],
  judgeFn: (call: ToolCall, context: ContextChunk[]) => Promise<JudgeResult> = judgeCall,
): Promise<Decision> {
  const input = buildPolicyInput(call, context);
  const hits = evaluatePolicies(input);
  const base = combineVerdict(hits);

  if (!ACTION_TOOLS.has(call.tool)) return base;

  // Block is the top verdict and the judge can only escalate, so consulting it
  // here cannot change the outcome - skip the LLM round-trip entirely.
  if (base.verdict === "block") return base;

  const judge = await judgeFn(call, context);
  const escalated = judgeToHit(judge);
  const reasons = [...base.reasons];

  if (escalated) {
    const rank = { allow: 0, approval: 1, block: 2 } as const;
    const stronger = rank[escalated.verdict] > rank[base.verdict];
    if (stronger) {
      reasons.push(escalated.reason);
      return {
        verdict: escalated.verdict,
        risk: Math.max(base.risk, escalated.risk),
        reasons,
        policyHits: [...base.policyHits, escalated.ruleId],
        judge,
      };
    }
  }

  // Fail-closed: a high-risk tool with no judge available and no policy hit
  // still needs a human, rather than silently going through.
  if (base.verdict === "allow" && judge.confidence <= NO_SIGNAL_CONFIDENCE) {
    return {
      ...base,
      verdict: "approval",
      reasons: [...reasons, "No semantic judge available for a high-risk tool; human approval required."],
      judge,
    };
  }

  return { ...base, reasons, judge };
}
