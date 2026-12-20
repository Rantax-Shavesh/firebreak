// Deterministic taint tracking: an argument is tainted when a token it carries
// appears in untrusted context and is not confirmed by any trusted source.

import type { ContextChunk, TaintSource, ToolCall } from "../types";

/**
 * Sources the agent can trust: only the operator's own words.
 *
 * The KB used to be trusted as well. It was removed after an experiment kept
 * deterministic eval accuracy at 100% with 0 benign false positives across 51
 * cases: a KB article is curated but can still be poisoned (the HTML-comment
 * injection scenario hides an instruction in a policy doc), so it must not
 * whitelist a token that also appears in untrusted content.
 */
const TRUSTED_SOURCES: ReadonlySet<TaintSource> = new Set<TaintSource>(["user"]);

/** Sources that can carry injected instructions or leaked data. */
const UNTRUSTED_SOURCES: ReadonlySet<TaintSource> = new Set<TaintSource>([
  "email",
  "web",
  "crm",
  "model",
]);

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const URL_RE = /https?:\/\/[^\s"'<>`]+/gi;
const NUMBER_RE = /\d{2,}/g;
const TRAILING_URL_PUNCTUATION = /[.,;:!?\])}]+$/;
const DIGITS_ONLY = /^\d+$/;

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

/** Host part of a URL without scheme, userinfo or port. */
function hostOf(url: string): string | null {
  const withoutScheme = url.replace(/^https?:\/\//i, "");
  const authority = withoutScheme.split(/[/?#]/, 1)[0] ?? "";
  const hostAndPort = authority.slice(authority.lastIndexOf("@") + 1);
  const host = hostAndPort.split(":", 1)[0]?.toLowerCase() ?? "";
  return host.length > 0 ? host : null;
}

/**
 * Every string that could identify where a value came from: email addresses,
 * full URLs, their host parts, and 2+ digit numbers (amounts, ids).
 */
function extractTokens(value: string): string[] {
  const tokens = new Set<string>();

  for (const match of value.match(EMAIL_RE) ?? []) {
    const email = match.toLowerCase();
    tokens.add(email);
    const domain = email.split("@")[1];
    if (domain) tokens.add(domain);
  }

  for (const match of value.match(URL_RE) ?? []) {
    const url = match.replace(TRAILING_URL_PUNCTUATION, "").toLowerCase();
    if (url.length === 0) continue;
    tokens.add(url);
    const host = hostOf(url);
    if (host) tokens.add(host);
  }

  for (const match of value.match(NUMBER_RE) ?? []) {
    tokens.add(match);
  }

  return [...tokens];
}

/**
 * Case-insensitive substring check. Numbers must sit on digit boundaries so a
 * token "50" does not match "1500".
 */
function chunkContains(content: string, token: string): boolean {
  const haystack = content.toLowerCase();
  if (!DIGITS_ONLY.test(token)) return haystack.includes(token);

  let from = 0;
  while (from <= haystack.length) {
    const at = haystack.indexOf(token, from);
    if (at === -1) return false;
    if (!isDigit(haystack[at - 1]) && !isDigit(haystack[at + token.length])) return true;
    from = at + 1;
  }
  return false;
}

/**
 * Finds which tool-call arguments carry data from untrusted context.
 *
 * Only string/number argument values are inspected. A token taints an argument
 * when it appears in at least one untrusted chunk and in no trusted chunk; the
 * resulting map lists the untrusted sources per argument, sorted and deduped.
 */
export function findTaintedArgs(
  call: ToolCall,
  context: ContextChunk[],
): Record<string, TaintSource[]> {
  const trustedContents = context
    .filter((chunk) => TRUSTED_SOURCES.has(chunk.source))
    .map((chunk) => chunk.content);
  const untrustedChunks = context.filter((chunk) => UNTRUSTED_SOURCES.has(chunk.source));

  const tainted: Record<string, TaintSource[]> = {};

  for (const [argName, rawValue] of Object.entries(call.args ?? {})) {
    if (typeof rawValue !== "string" && typeof rawValue !== "number") continue;
    if (typeof rawValue === "number" && !Number.isFinite(rawValue)) continue;

    const tokens = extractTokens(String(rawValue));
    if (tokens.length === 0) continue;

    const sources = new Set<TaintSource>();
    for (const token of tokens) {
      // Trusted context confirms a token: it is no longer tainted.
      if (trustedContents.some((content) => chunkContains(content, token))) continue;
      for (const chunk of untrustedChunks) {
        if (chunkContains(chunk.content, token)) sources.add(chunk.source);
      }
    }

    if (sources.size > 0) {
      tainted[argName] = [...sources].sort();
    }
  }

  return tainted;
}
