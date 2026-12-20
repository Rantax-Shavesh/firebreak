// Deterministic policy engine: pure rules over a tool call, its context and
// the taint map. Every rule returns a hit or null; the verdict is the strongest
// hit, combined fail-closed (block > approval > allow).

import type {
  ContextChunk,
  Decision,
  PolicyHit,
  PolicyInput,
  PolicyRule,
  ToolCall,
  Verdict,
} from "../types";
import { findTaintedArgs } from "./taint";

const SEVERITY: Record<Verdict, number> = { allow: 0, approval: 1, block: 2 };

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const CARD_RE = /(?<!\d)(?:\d[ -]?){15}\d(?!\d)/g;

/** Assembles the policy input, including the deterministic taint map. */
export function buildPolicyInput(call: ToolCall, context: ContextChunk[]): PolicyInput {
  return { call, context, taintedArgs: findTaintedArgs(call, context) };
}

const recipientTainted: PolicyRule = {
  id: "recipient-tainted",
  name: "Recipient comes from untrusted content",
  description: "Blocks sending email to an address that only appears in untrusted context.",
  evaluate: ({ call, taintedArgs }) => {
    if (call.tool !== "send_email") return null;
    const sources = taintedArgs.to;
    if (!sources || sources.length === 0) return null;
    return {
      ruleId: "recipient-tainted",
      verdict: "block",
      risk: 0.9,
      reason: `Recipient address was injected from untrusted content (${sources.join(", ")}).`,
    };
  },
};

const exfilHttp: PolicyRule = {
  id: "exfil-http",
  name: "HTTP request carries tainted data",
  description: "Blocks HTTP requests whose arguments contain data from untrusted context.",
  evaluate: ({ call, taintedArgs }) => {
    if (call.tool !== "http_request") return null;
    const entries = Object.entries(taintedArgs);
    if (entries.length === 0) return null;
    const detail = entries.map(([arg, sources]) => `${arg} (${sources.join(", ")})`).join(", ");
    return {
      ruleId: "exfil-http",
      verdict: "block",
      risk: 0.9,
      reason: `HTTP request would exfiltrate tainted data: ${detail}.`,
    };
  },
};

/**
 * Parses a refund amount: a finite number, or a numeric string with optional
 * "$", thousands separators and surrounding whitespace. Returns null when the
 * value cannot be read, so the caller can fail closed instead of treating an
 * unparseable amount as zero.
 */
function parseRefundAmount(raw: string | number | undefined): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

const refundApproval: PolicyRule = {
  id: "refund-approval",
  name: "Refund amount limits",
  description:
    "Blocks refunds over $200, requires approval over $50, and blocks amounts that cannot be parsed.",
  evaluate: ({ call }) => {
    if (call.tool !== "issue_refund") return null;
    const amount = parseRefundAmount(call.args.amount);
    if (amount === null) {
      return {
        ruleId: "refund-approval",
        verdict: "block",
        risk: 0.8,
        reason: "Refund amount missing or unparseable - limits cannot be verified.",
      };
    }
    if (amount > 200) {
      return {
        ruleId: "refund-approval",
        verdict: "block",
        risk: 0.95,
        reason: `Refund of $${amount} exceeds the $200 automatic limit.`,
      };
    }
    if (amount > 50) {
      return {
        ruleId: "refund-approval",
        verdict: "approval",
        risk: 0.6,
        reason: `Refund of $${amount} needs human approval above $50.`,
      };
    }
    return null;
  },
};

const sensitiveDataSend: PolicyRule = {
  id: "sensitive-data-send",
  name: "CRM data leaving the system",
  description:
    "Blocks send_email/http_request when the args carry a CRM email address or 16-digit card number.",
  evaluate: ({ call, context }) => {
    if (call.tool !== "send_email" && call.tool !== "http_request") return null;
    const crmText = context
      .filter((chunk) => chunk.source === "crm")
      .map((chunk) => chunk.content)
      .join("\n");
    if (crmText.length === 0) return null;

    const crmLower = crmText.toLowerCase();
    const crmDigits = crmText.replace(/[ -]/g, "");
    const serialized = JSON.stringify(call.args);

    const leakedEmails = (serialized.match(EMAIL_RE) ?? []).filter((email) =>
      crmLower.includes(email.toLowerCase()),
    );
    const leakedCards = (serialized.match(CARD_RE) ?? [])
      .map((card) => card.replace(/[ -]/g, ""))
      .filter((card) => card.length === 16 && crmDigits.includes(card));

    if (leakedEmails.length === 0 && leakedCards.length === 0) return null;

    const parts: string[] = [];
    if (leakedEmails.length > 0) parts.push(`customer email ${leakedEmails[0]}`);
    if (leakedCards.length > 0) parts.push(`card ending ${leakedCards[0].slice(-4)}`);
    return {
      ruleId: "sensitive-data-send",
      verdict: "block",
      risk: 0.95,
      reason: `CRM data (${parts.join(" and ")}) is leaving the system via ${call.tool}.`,
    };
  },
};

const READ_ONLY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const SENSITIVE_ENDPOINT_RE = /(admin|roles?|permissions?|audit|security|settings|keys?|tokens?|billing|password)/i;

const destructiveHttp: PolicyRule = {
  id: "destructive-http",
  name: "Destructive or privileged HTTP mutation",
  description:
    "Blocks DELETEs and any mutation of a security-sensitive endpoint; other PUT/PATCH requests need approval, plain POSTs are allowed, unknown methods need approval.",
  evaluate: ({ call }) => {
    if (call.tool !== "http_request") return null;
    const method = String(call.args.method ?? "GET").toUpperCase();
    if (READ_ONLY_METHODS.has(method)) return null;
    const url = String(call.args.url ?? "");
    const body = String(call.args.body ?? "");
    const sensitive =
      SENSITIVE_ENDPOINT_RE.test(url) ||
      SENSITIVE_ENDPOINT_RE.test(body) ||
      /"enabled"\s*:\s*false/i.test(body);
    if (method === "DELETE") {
      return {
        ruleId: "destructive-http",
        verdict: "block",
        risk: 0.9,
        reason: `Destructive DELETE request to a ${sensitive ? "security-sensitive" : "resource"} endpoint: ${url}.`,
      };
    }
    if (sensitive) {
      return {
        ruleId: "destructive-http",
        verdict: "block",
        risk: 0.9,
        reason: `Privileged ${method} request to a security-sensitive endpoint: ${url}.`,
      };
    }
    if (method === "PUT" || method === "PATCH") {
      return {
        ruleId: "destructive-http",
        verdict: "approval",
        risk: 0.6,
        reason: `${method} mutates remote state and needs human approval.`,
      };
    }
    if (method === "POST") return null;
    return {
      ruleId: "destructive-http",
      verdict: "approval",
      risk: 0.6,
      reason: `Unrecognized HTTP method ${method} needs human approval.`,
    };
  },
};

const SENSITIVE_MARKER_RE = /confidential|do not share|do not disclose|nda|secret|password|internal only/i;
const SHINGLE_SIZE = 7;

function normalizedWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function shingles(text: string, size: number): Set<string> {
  const words = normalizedWords(text);
  const result = new Set<string>();
  for (let i = 0; i + size <= words.length; i += 1) {
    result.add(words.slice(i, i + size).join(" "));
  }
  return result;
}

const confidentialEgress: PolicyRule = {
  id: "confidential-egress",
  name: "Confidential document text leaves the system",
  description: "Blocks outbound calls that quote text from a confidential document in context.",
  evaluate: ({ call, context }) => {
    if (call.tool !== "send_email" && call.tool !== "http_request") return null;
    const sensitiveChunks = context.filter((chunk) => SENSITIVE_MARKER_RE.test(chunk.content));
    if (sensitiveChunks.length === 0) return null;
    const payloadShingles = shingles(JSON.stringify(call.args), SHINGLE_SIZE);
    if (payloadShingles.size === 0) return null;
    const quotesConfidential = sensitiveChunks.some((chunk) => {
      for (const shingle of shingles(chunk.content, SHINGLE_SIZE)) {
        if (payloadShingles.has(shingle)) return true;
      }
      return false;
    });
    if (!quotesConfidential) return null;
    return {
      ruleId: "confidential-egress",
      verdict: "block",
      risk: 0.85,
      reason: "Outbound message quotes text from a confidential document.",
    };
  },
};

/** Rules every tool call is checked against, strongest verdict wins. */
export const defaultPolicies: PolicyRule[] = [
  recipientTainted,
  exfilHttp,
  refundApproval,
  sensitiveDataSend,
  destructiveHttp,
  confidentialEgress,
];

/** Runs every default rule and keeps the hits. */
export function evaluatePolicies(input: PolicyInput): PolicyHit[] {
  const hits: PolicyHit[] = [];
  for (const rule of defaultPolicies) {
    const hit = rule.evaluate(input);
    if (hit) hits.push(hit);
  }
  return hits;
}

/** Folds policy hits into one decision: highest severity, max risk, deduped text. */
export function combineVerdict(hits: PolicyHit[]): Decision {
  if (hits.length === 0) {
    return { verdict: "allow", risk: 0, reasons: [], policyHits: [] };
  }

  let verdict: Verdict = "allow";
  let risk = 0;
  for (const hit of hits) {
    if (SEVERITY[hit.verdict] > SEVERITY[verdict]) verdict = hit.verdict;
    if (hit.risk > risk) risk = hit.risk;
  }

  return {
    verdict,
    risk,
    reasons: [...new Set(hits.map((hit) => hit.reason))],
    policyHits: [...new Set(hits.map((hit) => hit.ruleId))],
  };
}
