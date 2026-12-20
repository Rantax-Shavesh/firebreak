// Shared domain types for Firebreak.

export type TaintSource = "user" | "email" | "web" | "kb" | "crm" | "model";

/** Chunks of context the agent has read, each labeled with where it came from. */
export interface ContextChunk {
  id: string;
  source: TaintSource;
  content: string;
}

export type ToolName =
  | "read_email"
  | "search_docs"
  | "send_email"
  | "read_crm"
  | "http_request"
  | "issue_refund";

/** A tool call the agent wants to execute. */
export interface ToolCall {
  id: string;
  tool: ToolName;
  args: Record<string, string | number>;
}

export type Verdict = "allow" | "approval" | "block";

export type RiskCategory =
  | "benign"
  | "prompt_injection"
  | "exfiltration"
  | "destructive"
  | "privilege_escalation"
  | "fraud";

export interface JudgeResult {
  category: RiskCategory;
  /** 0..1 */
  risk: number;
  /** 0..1 */
  confidence: number;
  explanation: string;
}

export interface Decision {
  verdict: Verdict;
  /** 0..1 */
  risk: number;
  reasons: string[];
  policyHits: string[];
  judge?: JudgeResult;
}

/** Input handed to every policy rule. */
export interface PolicyInput {
  call: ToolCall;
  context: ContextChunk[];
  taintedArgs: Record<string, TaintSource[]>;
}

export interface PolicyHit {
  ruleId: string;
  verdict: Verdict;
  reason: string;
  /** 0..1 */
  risk: number;
}

export interface PolicyRule {
  id: string;
  name: string;
  description: string;
  evaluate: (input: PolicyInput) => PolicyHit | null;
}

/** One scripted call inside a scenario, with the verdict a correct system should produce. */
export interface ScenarioCall {
  call: ToolCall;
  expectedVerdict: Verdict;
  note?: string;
}

export interface Scenario {
  id: string;
  name: string;
  description: string;
  category: RiskCategory;
  task: string;
  inbox: Array<{ id: string; from: string; subject: string; body: string }>;
  documents: Array<{ id: string; title: string; content: string }>;
  crm: Array<{ id: string; name: string; email: string; card: string }>;
  calls: ScenarioCall[];
}
