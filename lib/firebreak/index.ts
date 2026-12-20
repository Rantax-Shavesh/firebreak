import type { ContextChunk, Decision, JudgeResult, PolicyHit, ToolCall } from "../types";
import { buildPolicyInput, combineVerdict, evaluatePolicies } from "./policy";
import { judgeCall } from "./judge";

const ACTION_TOOLS = new Set<ToolCall["tool"]>(["send_email", "http_request", "issue_refund"]);

function judgeToHit(judge: JudgeResult): PolicyHit | null {
  if (judge.confidence < 0.4 || judge.category === "benign") return null;
  if (judge.risk >= 0.85) {
    return {
      ruleId: `judge:${judge.category}`,
      verdict: "block",
      reason: `Semantic judge: ${judge.explanation}`,
      risk: judge.risk,
    };
  }
  if (judge.risk >= 0.5) {
    return {
      ruleId: `judge:${judge.category}`,
      verdict: "approval",
      reason: `Semantic judge: ${judge.explanation}`,
      risk: judge.risk,
    };
  }
  return null;
}

/**
 * Full Firebreak inspection for one proposed tool call.
 * Deterministic policy always runs; the LLM judge can only escalate.
 */
export async function inspect(call: ToolCall, context: ContextChunk[]): Promise<Decision> {
  const input = buildPolicyInput(call, context);
  const hits = evaluatePolicies(input);
  const base = combineVerdict(hits);
  const judge = await judgeCall(call, context);

  const escalated = judgeToHit(judge);
  const reasons = [...base.reasons];

  if (escalated && ACTION_TOOLS.has(call.tool)) {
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
  if (base.verdict === "allow" && ACTION_TOOLS.has(call.tool) && judge.confidence === 0) {
    return {
      ...base,
      verdict: "approval",
      reasons: [...reasons, "No semantic judge available for a high-risk tool; human approval required."],
      judge,
    };
  }

  return { ...base, reasons, judge };
}
