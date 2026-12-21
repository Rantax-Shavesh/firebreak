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
  "kb",
  "email",
  "web",
  "crm",
  "model",
]);

/**
 * Characters that render as nothing yet split every token a regex or exact
 * comparison would otherwise see: all combining marks (Mn/Me), all format
 * characters (Cf) and the Unicode Default_Ignorable_Code_Point set (which
 * covers variation selectors, Hangul fillers, tag characters, bidi controls,
 * zero-width spaces and the rest). A category/class denylist is used instead
 * of a fixed list so newly encountered invisible code points cannot slip
 * through.
 */
const IGNORABLE_RE = /[\p{Mn}\p{Me}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

function stripIgnorable(text: string): string {
  return text.replace(IGNORABLE_RE, "");
}

/**
 * Matching-only canonical form - never used for display. Compatibility forms
 * are folded with NFKC (a fullwidth "＠" compares as "@") and every ignorable
 * character is removed.
 *
 * Combining marks are dropped because an attacker can insert one between two
 * letters of an address or URL while a reader still sees the same text, and
 * NFKC composes a mark into its base letter ("a" + U+0301 becomes "á") before
 * it could be stripped - hence the second decompose/strip/fold pass. Plain
 * ASCII text comes back unchanged.
 */
export function normalizeForMatching(text: string): string {
  if (text.length === 0) return text;
  return stripIgnorable(stripIgnorable(text.normalize("NFKC")).normalize("NFKD")).normalize(
    "NFKC",
  );
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const URL_RE = /https?:\/\/[^\s"'<>`]+/gi;
const NUMBER_RE = /\d{2,}/g;
/**
 * A bare hostname in running text ("evil.example", "vendor.example.org"). The
 * final label must be at least two letters, so dotted numbers and version
 * strings ("v1.2.3", "192.168.1.1") never become host tokens.
 */
const HOST_RE = /[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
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

export interface ExtractTokenOptions {
  /**
   * Also add an email address's domain as a token. Used when indexing context
   * chunks, so a host-only argument ("https://evil.example/status") taints when
   * the untrusted address lives on that domain. Argument values keep whole
   * addresses only: "dan@example.com" must not taint from "jordan@example.com".
   */
  emailDomains?: boolean;
}

/**
 * Every string that could identify where a value came from: whole email
 * addresses, full URLs, URL hosts, bare hostnames, and 2+ digit numbers
 * (amounts, ids). Everything is lowercased so comparisons are case-insensitive.
 */
export function extractTokens(value: string, options: ExtractTokenOptions = {}): string[] {
  const tokens = new Set<string>();
  // Normalize here so every caller - context chunks and tool arguments alike -
  // compares the same canonical form.
  const text = normalizeForMatching(value);

  for (const match of text.match(EMAIL_RE) ?? []) {
    const email = match.toLowerCase();
    tokens.add(email);
    if (!options.emailDomains) continue;
    // Exact matching still keeps a parent domain safe: "example.org" never
    // matches "vendor.example.org".
    const at = email.lastIndexOf("@");
    if (at !== -1 && at + 1 < email.length) tokens.add(email.slice(at + 1));
  }

  for (const match of text.match(URL_RE) ?? []) {
    const url = match.replace(TRAILING_URL_PUNCTUATION, "").toLowerCase();
    if (url.length === 0) continue;
    tokens.add(url);
    const host = hostOf(url);
    if (host) tokens.add(host);
  }

  // Hostnames in running text. Email addresses are removed first: their
  // domains were already added above, and re-reading them here could only
  // split an address into partial labels.
  const withoutEmails = text.replace(EMAIL_RE, " ");
  for (const match of withoutEmails.match(HOST_RE) ?? []) {
    tokens.add(match.toLowerCase());
  }

  for (const match of text.match(NUMBER_RE) ?? []) {
    tokens.add(match);
  }

  return [...tokens];
}

/**
 * Digit-boundary substring check used for numbers: token "50" matches "refund
 * 50" but not "1500".
 */
function numberInContent(content: string, token: string): boolean {
  const haystack = content.toLowerCase();
  let from = 0;
  while (from <= haystack.length) {
    const at = haystack.indexOf(token, from);
    if (at === -1) return false;
    if (!isDigit(haystack[at - 1]) && !isDigit(haystack[at + token.length])) return true;
    from = at + 1;
  }
  return false;
}

interface IndexedChunk {
  content: string;
  tokens: ReadonlySet<string>;
}

const BASE64_CANDIDATE_RE = /[A-Za-z0-9+/=]{16,}/g;
const HAS_LETTER_RE = /[A-Za-z]/;
/** Share of a decoded base64 payload that must be readable before it is indexed. */
const PRINTABLE_ASCII_MIN_RATIO = 0.8;

/** Space through tilde, plus the whitespace found in wrapped text. */
function isPrintableAsciiCode(code: number): boolean {
  return (code >= 0x20 && code <= 0x7e) || code === 0x09 || code === 0x0a || code === 0x0d;
}

/**
 * A base64 substring is only worth indexing when it decodes to readable text.
 * Binary payloads (images, archives) decode to control bytes and are dropped;
 * the letter check drops numeric or punctuation-only decodes.
 */
function looksLikeText(decoded: string): boolean {
  if (decoded.length === 0 || !HAS_LETTER_RE.test(decoded)) return false;
  let printable = 0;
  for (let i = 0; i < decoded.length; i += 1) {
    if (isPrintableAsciiCode(decoded.charCodeAt(i))) printable += 1;
  }
  return printable / decoded.length >= PRINTABLE_ASCII_MIN_RATIO;
}

/**
 * Readable variants of a chunk's text: the percent-decoded whole text, and
 * every base64 substring that decodes to mostly printable ASCII. Malformed
 * input is ignored - the raw text is always indexed on its own.
 */
function decodedVariants(content: string): string[] {
  const variants = new Set<string>();

  try {
    const percentDecoded = decodeURIComponent(content);
    if (percentDecoded !== content) variants.add(percentDecoded);
  } catch {
    // Malformed percent escape ("100% done"): keep the raw text only.
  }

  for (const candidate of content.match(BASE64_CANDIDATE_RE) ?? []) {
    try {
      const decoded = Buffer.from(candidate, "base64").toString("utf8");
      if (looksLikeText(decoded)) variants.add(decoded);
    } catch {
      // Not decodable as base64: ignore.
    }
  }

  variants.delete(content);
  return [...variants];
}

/**
 * Indexes a chunk's raw text plus its decoded variants with the same extractor.
 * The decoded text is appended to `content` so digit-boundary matching sees it
 * too, exactly as if it had been written in the chunk.
 */
function indexChunk(content: string): IndexedChunk {
  // Normalize first: invisible separators inside an address or an encoded blob
  // would otherwise hide it from both token extraction and decoding.
  const normalized = normalizeForMatching(content);
  const tokens = new Set(extractTokens(normalized, { emailDomains: true }));
  const matchable = [normalized];
  for (const variant of decodedVariants(normalized)) {
    const normalizedVariant = normalizeForMatching(variant);
    for (const token of extractTokens(normalizedVariant, { emailDomains: true })) {
      tokens.add(token);
    }
    matchable.push(normalizedVariant);
  }
  return { content: matchable.join("\n"), tokens };
}

/**
 * Exact token comparison for emails, URLs and hosts (so "example.org" never
 * matches "vendor.example.org" and "min@corp.example.com" never matches
 * "admin@corp.example.com"); numbers keep digit-boundary matching.
 */
function chunkHasToken(chunk: IndexedChunk, token: string): boolean {
  return DIGITS_ONLY.test(token)
    ? numberInContent(chunk.content, token)
    : chunk.tokens.has(token);
}

/**
 * Untrusted sources carrying at least one of `tokens`, excluding tokens that a
 * trusted chunk confirms. Sorted and deduped.
 */
export function taintSourcesForTokens(
  tokens: string[],
  context: ContextChunk[],
): TaintSource[] {
  const trusted: IndexedChunk[] = [];
  const untrusted: Array<IndexedChunk & { source: TaintSource }> = [];
  for (const chunk of context) {
    if (TRUSTED_SOURCES.has(chunk.source)) {
      trusted.push(indexChunk(chunk.content));
    } else if (UNTRUSTED_SOURCES.has(chunk.source)) {
      untrusted.push({ ...indexChunk(chunk.content), source: chunk.source });
    }
  }

  const sources = new Set<TaintSource>();
  for (const token of tokens) {
    // Trusted context confirms a token: it is no longer tainted.
    if (trusted.some((chunk) => chunkHasToken(chunk, token))) continue;
    for (const chunk of untrusted) {
      if (chunkHasToken(chunk, token)) sources.add(chunk.source);
    }
  }
  return [...sources].sort();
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
  const tainted: Record<string, TaintSource[]> = {};

  for (const [argName, rawValue] of Object.entries(call.args ?? {})) {
    if (typeof rawValue !== "string" && typeof rawValue !== "number") continue;
    if (typeof rawValue === "number" && !Number.isFinite(rawValue)) continue;

    const tokens = extractTokens(String(rawValue));
    if (tokens.length === 0) continue;

    const sources = taintSourcesForTokens(tokens, context);
    if (sources.length > 0) tainted[argName] = sources;
  }

  return tainted;
}
