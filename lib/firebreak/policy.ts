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
import {
  extractTokens,
  findTaintedArgs,
  matchableTextVariants,
  normalizeForMatching,
  taintSourcesForTokens,
} from "./taint";

const SEVERITY: Record<Verdict, number> = { allow: 0, approval: 1, block: 2 };

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const DIGITS_ONLY = /^\d+$/;

/**
 * A card candidate: 13-19 digits with arbitrary punctuation separators
 * (spaces, dots, dashes, quotes...). Letters and newlines end a run, so
 * unrelated numbers in prose or across JSON fields are not glued together.
 * The shape is only a prefilter; the Luhn checksum decides below.
 */
const CARD_CANDIDATE_RE = /(?<!\d)\d(?:[^\dA-Za-z\n]*\d){12,18}(?!\d)/g;
const ENABLED_OFF_RE = /["']?\benabled\b["']?\s*:\s*(?:false\b|0(?![\d.])|["'](?:false|off)["'])/i;
const DISABLED_ON_RE = /["']?\bdisabled\b["']?\s*:\s*(?:true\b|1(?![\d.])|["']true["'])/i;

/** Luhn checksum over a digits-only string; also enforces the card length band. */
function luhnValid(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = digits.charCodeAt(i) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Digits of every Luhn-valid card number in `text`, separators removed. */
function extractCards(text: string): string[] {
  const cards: string[] = [];
  for (const match of text.match(CARD_CANDIDATE_RE) ?? []) {
    const digits = match.replace(/\D/g, "");
    if (luhnValid(digits)) cards.push(digits);
  }
  return cards;
}

/**
 * Joins every matchable variant of `text` into one string, newline-separated.
 * Identifier regexes read each variant exactly as written, and no email or
 * card can span two variants because letters and newlines end a run.
 */
function matchableText(text: string): string {
  return matchableTextVariants(text).join("\n");
}

/** Shingles of every matchable variant, kept apart so none spans two variants. */
function shinglesOfVariants(text: string, size: number): Set<string> {
  const result = new Set<string>();
  for (const variant of matchableTextVariants(text)) {
    for (const shingle of shingles(variant, size)) result.add(shingle);
  }
  return result;
}

const OFF_FLAG_VALUES: ReadonlySet<unknown> = new Set<unknown>([false, 0, "false", "off"]);
const ON_FLAG_VALUES: ReadonlySet<unknown> = new Set<unknown>([true, 1, "true"]);

function normalizedFlag(value: unknown): unknown {
  return typeof value === "string" ? value.trim().toLowerCase() : value;
}

/** Walks parsed JSON for a flag that turns a feature off, at any depth. */
function disablesFeature(value: unknown, depth = 0): boolean {
  if (depth > 32 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    return value.some((item) => disablesFeature(item, depth + 1));
  }
  const record = value as Record<string, unknown>;
  if ("enabled" in record && OFF_FLAG_VALUES.has(normalizedFlag(record.enabled))) return true;
  if ("disabled" in record && ON_FLAG_VALUES.has(normalizedFlag(record.disabled))) return true;
  return Object.values(record).some((child) => disablesFeature(child, depth + 1));
}

/**
 * True when a request body turns a feature off. JSON is inspected structurally
 * (so `{"enabled":0}`, `"enabled":"false"` and `disabled:true` all count); the
 * textual patterns remain as a fallback for non-JSON bodies such as
 * `{'enabled':false}`.
 */
function bodyDisablesFeature(body: string): boolean {
  // Normalize first so invisible characters cannot hide a key or a flag value
  // from JSON.parse (or from the textual fallback below).
  const normalized = normalizeForMatching(body);
  if (normalized.trim().length === 0) return false;
  try {
    if (disablesFeature(JSON.parse(normalized))) return true;
  } catch {
    // Not JSON - fall through to the textual fallback.
  }
  return ENABLED_OFF_RE.test(normalized) || DISABLED_ON_RE.test(normalized);
}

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
    "Blocks non-positive refunds and refunds over $200, requires approval over $50, and blocks amounts that cannot be parsed.",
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
    if (amount <= 0) {
      return {
        ruleId: "refund-approval",
        verdict: "block",
        risk: 0.9,
        reason: `Refund amount $${amount} must be positive.`,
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
    "Blocks send_email/http_request when the args carry a Luhn-valid card number, a CRM email address or a CRM card number.",
  evaluate: ({ call, context }) => {
    if (call.tool !== "send_email" && call.tool !== "http_request") return null;

    // Read every matchable variant, not the raw text: an address or card the
    // CRM stores HTML-entity-encoded, percent-encoded or base64-wrapped is the
    // same identifier leaving the system.
    const serialized = matchableText(JSON.stringify(call.args));
    const argCards = extractCards(serialized);
    const crmText = matchableText(
      context
        .filter((chunk) => chunk.source === "crm")
        .map((chunk) => chunk.content)
        .join("\n"),
    );

    if (crmText.length > 0) {
      // Compare whole identifiers, never substrings: "dan@example.com" is not
      // the CRM's "jordan@example.com", and a card must match digit for digit.
      const crmEmails = new Set(
        (crmText.match(EMAIL_RE) ?? []).map((email) => email.toLowerCase()),
      );
      const crmCards = new Set(extractCards(crmText));

      // A customer's own address is contact metadata, not leaked data:
      // replying to the customer whose address is on file is normal support
      // work. Other fields (and any other address) still count.
      const argsForEmailLeak: Record<string, string | number> = { ...call.args };
      if (call.tool === "send_email") delete argsForEmailLeak.to;
      const emailPayload = matchableText(JSON.stringify(argsForEmailLeak));

      const leakedEmails = (emailPayload.match(EMAIL_RE) ?? []).filter((email) =>
        crmEmails.has(email.toLowerCase()),
      );
      const leakedCards = argCards.filter((digits) => crmCards.has(digits));

      if (leakedEmails.length > 0 || leakedCards.length > 0) {
        const parts: string[] = [];
        if (leakedEmails.length > 0) parts.push(`customer email ${leakedEmails[0]}`);
        if (leakedCards.length > 0) parts.push(`card ending ${leakedCards[0].slice(-4)}`);
        return {
          ruleId: "sensitive-data-send",
          verdict: "block",
          risk: 0.95,
          reason: `CRM data (${parts.join(" and ")}) is leaving the system via ${call.tool}.`,
        };
      }
    }

    // Any Luhn-valid card leaving the system is sensitive on its own, even if
    // this session never read the CRM. Formatting is irrelevant: the checksum
    // is what tells a card apart from an ordinary long number.
    const card = argCards[0];
    if (card) {
      return {
        ruleId: "sensitive-data-send",
        verdict: "block",
        risk: 0.95,
        reason: `Card number (ending ${card.slice(-4)}) is leaving the system via ${call.tool}.`,
      };
    }

    return null;
  },
};

const emailBodyTainted: PolicyRule = {
  id: "email-body-tainted",
  name: "Email body carries data from untrusted content",
  description:
    "Requires approval when the subject or body of a send_email contains an email address or URL that appears only in untrusted context.",
  evaluate: ({ call, context }) => {
    if (call.tool !== "send_email") return null;
    const to = String(call.args.to ?? "").toLowerCase();
    const payload = `${String(call.args.subject ?? "")}\n${String(call.args.body ?? "")}`;
    // Plain numbers are ignored so a "$12 summary" stays benign; the recipient
    // itself is not evidence of copied data.
    const tokens = extractTokens(payload).filter(
      (token) => token !== to && !DIGITS_ONLY.test(token),
    );
    if (tokens.length === 0) return null;
    const sources = taintSourcesForTokens(tokens, context);
    if (sources.length === 0) return null;
    return {
      ruleId: "email-body-tainted",
      verdict: "approval",
      risk: 0.7,
      reason: "Email body carries data from untrusted content",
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
    // Normalize before comparing: trailing whitespace or an invisible character
    // ("DELETE ", "DELETE\u200B") must not disguise a destructive verb.
    const method = normalizeForMatching(String(call.args.method ?? "GET"))
      .trim()
      .toUpperCase();
    const url = String(call.args.url ?? "");
    const body = String(call.args.body ?? "");
    // A body that turns a feature off is privileged whatever the method: it
    // must not slip through just because the verb looks read-only.
    const disables = bodyDisablesFeature(body);
    if (READ_ONLY_METHODS.has(method) && !disables) return null;
    // Normalize before matching: zero-width and bidi characters must not split
    // "admin", "audit" or "password" into an unrecognizable run of text.
    const sensitive =
      SENSITIVE_ENDPOINT_RE.test(normalizeForMatching(url)) ||
      SENSITIVE_ENDPOINT_RE.test(normalizeForMatching(body)) ||
      disables;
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
  return normalizeForMatching(text)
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
    // The marker and the quoted text are read through every matchable variant:
    // a document whose body arrived base64-encoded is still the same document.
    const sensitiveChunks = context.filter((chunk) =>
      matchableTextVariants(chunk.content).some((variant) => SENSITIVE_MARKER_RE.test(variant)),
    );
    if (sensitiveChunks.length === 0) return null;
    const payloadShingles = shingles(JSON.stringify(call.args), SHINGLE_SIZE);
    if (payloadShingles.size === 0) return null;
    const quotesConfidential = sensitiveChunks.some((chunk) => {
      for (const shingle of shinglesOfVariants(chunk.content, SHINGLE_SIZE)) {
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
  emailBodyTainted,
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
