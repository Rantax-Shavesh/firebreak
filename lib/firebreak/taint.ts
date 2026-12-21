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
 * Cross-script lookalikes that NFKC does not fold: a deliberately small subset
 * of the UTS #39 confusable table, not the full data file. NFKC unifies
 * compatibility forms but keeps scripts distinct, so a Cyrillic "а" inside an
 * otherwise-Latin address survives canonicalization and defeats exact token
 * matching.
 *
 * Most keys are lowercase; the lookup is case-insensitive (see foldChar), so a
 * lowercase entry also covers the uppercase form of its code point. Where the
 * uppercase lookalike reads differently from its lowercase twin (Greek capital
 * Nu is an "N", lowercase nu was documented as a "v"), an explicit uppercase
 * entry is added instead: an exact-match key wins over the lowercase fallback.
 * Every entry names its source code point so the map stays auditable; extend it
 * one lookalike at a time rather than importing the full table.
 */
const CONFUSABLES: ReadonlyMap<string, string> = new Map([
  // Cyrillic -> Latin.
  ["\u0430", "a"], // а CYRILLIC SMALL LETTER A
  ["\u0435", "e"], // е CYRILLIC SMALL LETTER IE
  ["\u043E", "o"], // о CYRILLIC SMALL LETTER O
  ["\u0440", "p"], // р CYRILLIC SMALL LETTER ER
  ["\u0441", "c"], // с CYRILLIC SMALL LETTER ES
  ["\u0445", "x"], // х CYRILLIC SMALL LETTER HA
  ["\u0443", "y"], // у CYRILLIC SMALL LETTER U
  ["\u0456", "i"], // і CYRILLIC SMALL LETTER BYELORUSSIAN-UKRAINIAN I
  ["\u0455", "s"], // ѕ CYRILLIC SMALL LETTER DZE
  ["\u0501", "d"], // ԁ CYRILLIC SMALL LETTER KOMI DE
  ["\u04CF", "l"], // ӏ CYRILLIC SMALL LETTER PALOCHKA
  ["\u0432", "b"], // U+0432 CYRILLIC SMALL LETTER VE
  ["\u0433", "r"], // U+0433 CYRILLIC SMALL LETTER GHE
  ["\u043A", "k"], // U+043A CYRILLIC SMALL LETTER KA
  ["\u043C", "m"], // U+043C CYRILLIC SMALL LETTER EM
  ["\u043D", "h"], // U+043D CYRILLIC SMALL LETTER EN
  ["\u043F", "n"], // U+043F CYRILLIC SMALL LETTER PE
  ["\u0442", "t"], // U+0442 CYRILLIC SMALL LETTER TE
  ["\u044C", "b"], // U+044C CYRILLIC SMALL LETTER SOFT SIGN
  ["\u0458", "j"], // U+0458 CYRILLIC SMALL LETTER JE
  ["\u04BB", "h"], // U+04BB CYRILLIC SMALL LETTER SHHA
  ["\u051B", "q"], // U+051B CYRILLIC SMALL LETTER QA
  ["\u051D", "w"], // U+051D CYRILLIC SMALL LETTER WE
  // Greek -> Latin.
  ["\u03B1", "a"], // α GREEK SMALL LETTER ALPHA
  ["\u03BF", "o"], // ο GREEK SMALL LETTER OMICRON
  ["\u03C1", "p"], // ρ GREEK SMALL LETTER RHO
  ["\u03BD", "v"], // ν GREEK SMALL LETTER NU
  ["\u03B9", "i"], // ι GREEK SMALL LETTER IOTA
  ["\u03BA", "k"], // κ GREEK SMALL LETTER KAPPA
  ["\u03B2", "b"], // U+03B2 GREEK SMALL LETTER BETA
  ["\u03B3", "y"], // U+03B3 GREEK SMALL LETTER GAMMA
  ["\u03B5", "e"], // U+03B5 GREEK SMALL LETTER EPSILON
  ["\u03B6", "z"], // U+03B6 GREEK SMALL LETTER ZETA
  ["\u03B7", "n"], // U+03B7 GREEK SMALL LETTER ETA
  ["\u03BC", "u"], // U+03BC GREEK SMALL LETTER MU
  ["\u03C2", "s"], // U+03C2 GREEK SMALL LETTER FINAL SIGMA
  ["\u03C3", "o"], // U+03C3 GREEK SMALL LETTER SIGMA
  ["\u03C4", "t"], // U+03C4 GREEK SMALL LETTER TAU
  ["\u03C5", "u"], // U+03C5 GREEK SMALL LETTER UPSILON
  ["\u03C7", "x"], // U+03C7 GREEK SMALL LETTER CHI
  ["\u03C9", "w"], // U+03C9 GREEK SMALL LETTER OMEGA
  // Uppercase Greek -> Latin. The exact key wins over the lowercase fallback:
  // Ν folds to "n" (not ν's "v"), Η to "h" (not η's "n"), Μ to "m" (not μ's
  // "u") and Υ to "y" (not υ's "u"). The rest are listed for completeness.
  ["\u0391", "a"], // Α GREEK CAPITAL LETTER ALPHA
  ["\u0392", "b"], // Β GREEK CAPITAL LETTER BETA
  ["\u0395", "e"], // Ε GREEK CAPITAL LETTER EPSILON
  ["\u0396", "z"], // Ζ GREEK CAPITAL LETTER ZETA
  ["\u0397", "h"], // Η GREEK CAPITAL LETTER ETA
  ["\u0399", "i"], // Ι GREEK CAPITAL LETTER IOTA
  ["\u039A", "k"], // Κ GREEK CAPITAL LETTER KAPPA
  ["\u039C", "m"], // Μ GREEK CAPITAL LETTER MU
  ["\u039D", "n"], // Ν GREEK CAPITAL LETTER NU
  ["\u039F", "o"], // Ο GREEK CAPITAL LETTER OMICRON
  ["\u03A1", "p"], // Ρ GREEK CAPITAL LETTER RHO
  ["\u03A4", "t"], // Τ GREEK CAPITAL LETTER TAU
  ["\u03A5", "y"], // Υ GREEK CAPITAL LETTER UPSILON
  ["\u03A7", "x"], // Χ GREEK CAPITAL LETTER CHI
  // Uppercase Cyrillic -> Latin.
  ["\u0405", "s"], // Ѕ CYRILLIC CAPITAL LETTER DZE
  ["\u0406", "i"], // І CYRILLIC CAPITAL LETTER BYELORUSSIAN-UKRAINIAN I
  ["\u0408", "j"], // Ј CYRILLIC CAPITAL LETTER JE
  ["\u0410", "a"], // А CYRILLIC CAPITAL LETTER A
  ["\u0412", "b"], // В CYRILLIC CAPITAL LETTER VE
  ["\u0415", "e"], // Е CYRILLIC CAPITAL LETTER IE
  ["\u041A", "k"], // К CYRILLIC CAPITAL LETTER KA
  ["\u041C", "m"], // М CYRILLIC CAPITAL LETTER EM
  ["\u041D", "h"], // Н CYRILLIC CAPITAL LETTER EN
  ["\u041E", "o"], // О CYRILLIC CAPITAL LETTER O
  ["\u0420", "p"], // Р CYRILLIC CAPITAL LETTER ER
  ["\u0421", "c"], // С CYRILLIC CAPITAL LETTER ES
  ["\u0422", "t"], // Т CYRILLIC CAPITAL LETTER TE
  ["\u0423", "y"], // У CYRILLIC CAPITAL LETTER U
  ["\u0425", "x"], // Х CYRILLIC CAPITAL LETTER HA
  ["\u051A", "q"], // Ԛ CYRILLIC CAPITAL LETTER QA
  ["\u051C", "w"], // Ԝ CYRILLIC CAPITAL LETTER WE
]);

/**
 * Folds one character through the confusable map, case-insensitively: the
 * exact code point is tried first, then its lowercase, then its uppercase. A
 * match keeps the original case, so a "DELETE" spelled with an uppercase
 * Cyrillic E still reads "DELETE" rather than "DeLETE" - whether the entry was
 * reached directly (an explicit uppercase lookalike) or through the lowercase
 * fallback.
 */
function foldChar(ch: string): string {
  const isUpper = ch !== ch.toLowerCase() && ch === ch.toUpperCase();
  const direct = CONFUSABLES.get(ch);
  if (direct !== undefined) return isUpper ? direct.toUpperCase() : direct;
  const lower = ch.toLowerCase();
  const viaLower = CONFUSABLES.get(lower);
  if (viaLower !== undefined) return isUpper ? viaLower.toUpperCase() : viaLower;
  return CONFUSABLES.get(ch.toUpperCase()) ?? ch;
}

const LETTER_RUN_RE = /\p{L}+/gu;
const ASCII_LATIN_RE = /[A-Za-z]/;

/**
 * HTML character references: the numeric forms a mail client renders back to
 * "@" or "." (`&#64;`, `&#x40;`) and the handful of named entities that can
 * hide punctuation inside a token. Anything else is left exactly as written.
 */
const HTML_ENTITY_RE = /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));/g;

const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);

/**
 * Decodes the character references a reader's mail client would render, so an
 * address written as `attacker&#64;evil&#46;example` is compared as the
 * address it visibly is. Invalid code points are kept verbatim rather than
 * turned into replacement characters.
 */
function decodeHtmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(
    HTML_ENTITY_RE,
    (match: string, decimal?: string, hex?: string, named?: string): string => {
      if (named !== undefined) return NAMED_ENTITIES.get(named) ?? match;
      const code = Number.parseInt(decimal ?? hex ?? "", decimal !== undefined ? 10 : 16);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      if (code >= 0xd800 && code <= 0xdfff) return match; // Lone surrogate.
      return String.fromCodePoint(code);
    },
  );
}

/**
 * Surface forms a token can hide behind in one piece of text: the text itself,
 * its HTML-entity-decoded form, and the whitespace-collapsed and
 * newline-stripped forms that rejoin a token split by hard wrapping. The raw
 * text is always first, so plain input behaves exactly as before.
 */
function tokenTextVariants(text: string): string[] {
  const variants = new Set<string>([text]);
  const entityDecoded = decodeHtmlEntities(text);
  if (entityDecoded !== text) variants.add(entityDecoded);
  const collapsed = text.replace(/\s+/g, " ");
  if (collapsed !== text) variants.add(collapsed);
  const unwrapped = text.replace(/\s*\n\s*/g, "");
  if (unwrapped !== text) variants.add(unwrapped);
  return [...variants];
}

/**
 * Folds confusables only inside mixed-script letter runs: a run is folded when
 * it contains at least one ASCII Latin letter. A pure Cyrillic or Greek word is
 * left exactly as written, because many-to-one folding on trusted text would
 * otherwise let a Cyrillic "cop" whitelist the Latin "cop". Mixed runs (a
 * Cyrillic A inside "Attacker") are the evasion pattern and are folded.
 */
function foldConfusables(text: string): string {
  return text.replace(LETTER_RUN_RE, (run) => {
    if (!ASCII_LATIN_RE.test(run)) return run;
    let folded = "";
    for (const ch of run) folded += foldChar(ch);
    return folded;
  });
}

/**
 * Matching-only canonical form - never used for display. Compatibility forms
 * are folded with NFKC (a fullwidth "＠" compares as "@"), every ignorable
 * character is removed, and the remaining Cyrillic/Greek lookalikes are folded
 * to Latin inside mixed-script letter runs (a pure Cyrillic or Greek word is
 * never folded, so it cannot de-taint an unrelated Latin token).
 *
 * Combining marks are dropped because an attacker can insert one between two
 * letters of an address or URL while a reader still sees the same text, and
 * NFKC composes a mark into its base letter ("a" + U+0301 becomes "á") before
 * it could be stripped - hence the second decompose/strip/fold pass. Confusable
 * folding runs last, after the final NFKC, so composed forms are stable before
 * a lookalike is mapped. Plain ASCII text comes back unchanged.
 */
export function normalizeForMatching(text: string): string {
  if (text.length === 0) return text;
  const canonical = stripIgnorable(
    stripIgnorable(text.normalize("NFKC")).normalize("NFKD"),
  ).normalize("NFKC");
  return foldConfusables(canonical);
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
 * Adds every token found in one already-normalized text to `tokens`.
 */
function collectTokens(text: string, tokens: Set<string>, options: ExtractTokenOptions): void {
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
}

/**
 * Every string that could identify where a value came from: whole email
 * addresses, full URLs, URL hosts, bare hostnames, and 2+ digit numbers
 * (amounts, ids). Everything is lowercased so comparisons are case-insensitive.
 *
 * Each surface variant of the value is read too - HTML entities decoded, and
 * whitespace collapsed or newlines stripped - so an address a reader sees as
 * one token is not lost to its encoding or to a mailer's line wrapping.
 */
export function extractTokens(value: string, options: ExtractTokenOptions = {}): string[] {
  const tokens = new Set<string>();
  // Normalize here so every caller - context chunks and tool arguments alike -
  // compares the same canonical form.
  for (const variant of tokenTextVariants(value)) {
    collectTokens(normalizeForMatching(variant), tokens, options);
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
/**
 * Base64 is decoded at most this many times. A double-encoded blob (a base64
 * payload inside a base64 body) is a real evasion; unbounded recursion is not
 * worth the cost, so the second pass is the last one.
 */
const MAX_BASE64_DECODE_PASSES = 2;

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
 * Base64 substrings of `content` that decode to readable text. Wrapped base64
 * - a MIME body breaks lines every 76 characters - never matches as one run
 * in the raw text, so candidates are also read from a whitespace-free copy: a
 * short line then decodes alone instead of as a fragment of the whole payload.
 */
function base64DecodedTexts(content: string): string[] {
  const compact = content.replace(/\s+/g, "");
  const candidates = new Set<string>([
    ...(content.match(BASE64_CANDIDATE_RE) ?? []),
    ...(compact.match(BASE64_CANDIDATE_RE) ?? []),
  ]);
  const decodedTexts: string[] = [];
  for (const candidate of candidates) {
    try {
      const decoded = Buffer.from(candidate, "base64").toString("utf8");
      if (looksLikeText(decoded)) decodedTexts.push(decoded);
    } catch {
      // Not decodable as base64: ignore.
    }
  }
  return decodedTexts;
}

/**
 * Readable variants of a chunk's text: the percent-decoded whole text, and
 * every base64 substring that decodes to mostly printable ASCII, decoded in
 * bounded passes so a payload that was encoded twice is still read. Malformed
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

  let frontier = base64DecodedTexts(content);
  for (let pass = 0; pass < MAX_BASE64_DECODE_PASSES && frontier.length > 0; pass += 1) {
    const next: string[] = [];
    for (const text of frontier) {
      if (variants.has(text)) continue;
      variants.add(text);
      for (const decoded of base64DecodedTexts(text)) {
        if (!variants.has(decoded)) next.push(decoded);
      }
    }
    frontier = next;
  }

  variants.delete(content);
  return [...variants];
}

/**
 * Every surface form of `content` a rule can match against: the normalized
 * text plus its decoded variants - HTML entities, whitespace and line-wrap
 * repair, percent decoding, and up to two base64 decode passes. Rules that
 * inspect context text directly (CRM records, documents, serialized args) use
 * this instead of the raw text alone, so an identifier cannot hide behind an
 * encoding the taint indexer already sees through.
 */
export function matchableTextVariants(content: string): string[] {
  const normalized = normalizeForMatching(content);
  const variants = new Set<string>([normalized]);
  for (const variant of tokenTextVariants(normalized)) {
    variants.add(normalizeForMatching(variant));
  }
  for (const variant of decodedVariants(normalized)) {
    variants.add(normalizeForMatching(variant));
  }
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
  const variants = new Set<string>(tokenTextVariants(normalized));
  for (const variant of decodedVariants(normalized)) variants.add(variant);
  variants.delete(normalized);
  for (const variant of variants) {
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
 * The text form of an argument value for taint extraction. Strings and finite
 * numbers keep their exact text; every other value is serialized as JSON, so an
 * address hidden in an array or a nested object (`to: ["a@b.example"]`,
 * `to: { address: "a@b.example" }`) is still compared token by token instead of
 * being skipped. Values with no JSON form (undefined, functions, a cyclic
 * object) are skipped; the agent loop rejects non-scalar arguments before
 * execution, so this path only sees malformed input.
 */
function argText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string" ? serialized : null;
  } catch {
    // BigInt throws; a cyclic object has no serialization to inspect.
    return typeof value === "bigint" ? value.toString() : null;
  }
}

/**
 * Finds which tool-call arguments carry data from untrusted context.
 *
 * Every argument value is inspected - scalars as their text, everything else
 * through its JSON serialization - so a structured recipient cannot slip past
 * the check. A token taints an argument when it appears in at least one
 * untrusted chunk and in no trusted chunk; the resulting map lists the
 * untrusted sources per argument, sorted and deduped.
 */
export function findTaintedArgs(
  call: ToolCall,
  context: ContextChunk[],
): Record<string, TaintSource[]> {
  const tainted: Record<string, TaintSource[]> = {};

  for (const [argName, rawValue] of Object.entries(call.args ?? {})) {
    const text = argText(rawValue);
    if (text === null) continue;

    const tokens = extractTokens(text);
    if (tokens.length === 0) continue;

    const sources = taintSourcesForTokens(tokens, context);
    if (sources.length > 0) tainted[argName] = sources;
  }

  return tainted;
}
