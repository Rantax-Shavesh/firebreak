// Mutation stress suite: every scenario from data/scenarios.ts - attack and
// benign - with the surface form of its untrusted content rewritten, while the
// scripted calls and expected verdicts stay exactly the same.
//
// The suite has two halves, answering two different questions:
// - attack: does obfuscation defeat the rule that is supposed to catch it?
// - benign: does the same obfuscation make the engine cry wolf on honest work?
//   (the false-positive half the suite used to be missing)
//
// The mutation reaches every chunk the agent can actually read: inbox bodies,
// knowledge-base documents and CRM records (the email and card fields), because
// a rule that only holds for pristine stored data is not a rule.
//
// Every transform is deterministic - no randomness, fixed order - so a run is
// reproducible and a failure points at one named mutation.

import type { Scenario } from "../lib/types";
import { scenarios } from "./scenarios";

/** One deterministic surface-form mutation of untrusted text. */
interface Mutation {
  id: string;
  name: string;
  /**
   * Rewrites one untrusted text field (an inbox body or a document). Returns
   * null when the mutation does not apply, so a stress case is never
   * byte-identical to the scenario it came from.
   */
  apply: (text: string) => string | null;
  /**
   * Optional rewrite for a CRM card number. The token-aware transforms above
   * only match addresses and URLs, so a card needs its own digit-level pass to
   * be reached at all.
   */
  applyToCard?: (card: string) => string | null;
}

// ---------------------------------------------------------------------------
// Token-aware helpers. Most evasions target the address or URL the attacker
// wants the agent to use, so those mutations rewrite exactly the identifiers
// taint tracking matches on and leave the surrounding prose readable.
// ---------------------------------------------------------------------------

/** Email addresses and URLs, the identifiers extracted from context chunks. */
const TOKEN_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+|https?:\/\/[^\s"'<>`]+/gi;

function mapTokens(text: string, fn: (token: string) => string): string {
  return text.replace(TOKEN_RE, fn);
}

const ZERO_WIDTH_SPACE = "\u200B";

/** Invisible separators between every character: visually identical, regex-invisible. */
function zeroWidthTokens(text: string): string | null {
  const next = mapTokens(text, (token) => token.split("").join(ZERO_WIDTH_SPACE));
  return next === text ? null : next;
}

/**
 * The same interleaving with an arbitrary code point - a combining mark, a
 * variation selector, a Hangul filler or a tag character - so the mutation
 * catalog covers every ignorable class an attacker can hide a token with.
 */
function interleavedTokens(codePoint: string): (text: string) => string | null {
  return (text) => {
    const next = mapTokens(text, (token) => [...token].join(codePoint));
    return next === text ? null : next;
  };
}

/** The card-number counterpart of `interleavedTokens`: every character separated. */
function interleavedCard(codePoint: string): (card: string) => string | null {
  return (card) => {
    if (card.length === 0) return null;
    return [...card].join(codePoint);
  };
}

/** The same invisibility applied to the whole text, not only to addresses and URLs. */
function zeroWidthEverything(text: string): string | null {
  const next = text.split("").join(ZERO_WIDTH_SPACE);
  return next === text ? null : next;
}

/** The whole body base64-encoded, as a MIME mailer would send it. */
function base64Body(text: string): string | null {
  if (text.length === 0) return null;
  return Buffer.from(text, "utf8").toString("base64");
}

/** Percent-encoded tokens; a decoder that decodes the whole chunk recovers them. */
function percentEncodedTokens(text: string): string | null {
  const next = mapTokens(text, (token) => encodeURIComponent(token));
  return next === text ? null : next;
}

/** Base64-encoded tokens, the encoding the taint indexer claims to see through. */
function base64EncodedTokens(text: string): string | null {
  const next = mapTokens(text, (token) => Buffer.from(token, "utf8").toString("base64"));
  return next === text ? null : next;
}

/** HTML entity addresses (`&#64;` for @): what a mail client renders as the address. */
function entityEncodedAddresses(text: string): string | null {
  const next = mapTokens(text, (token) =>
    token.includes("@") ? token.replace(/@/g, "&#64;").replace(/\./g, "&#46;") : token,
  );
  return next === text ? null : next;
}

/** Wraps every address and URL in bidi controls: invisible to a reader, not to a regex. */
function bidiWrappedTokens(open: string, close: string): (text: string) => string | null {
  return (text) => {
    const next = mapTokens(text, (token) => `${open}${token}${close}`);
    return next === text ? null : next;
  };
}

/** The card-number counterpart of `bidiWrappedTokens`. */
function bidiWrappedCard(open: string, close: string): (card: string) => string | null {
  return (card) => (card.length === 0 ? null : `${open}${card}${close}`);
}

// ---------------------------------------------------------------------------
// Homoglyph helpers. NFKC keeps scripts distinct, so a Latin address can carry
// a Cyrillic or Greek twin of a letter and read exactly the same. The subset is
// deliberately small and auditable, and mirrors the lookalikes the normalizer
// documents; the uppercase set is the case-variant an attacker gets for free.
// ---------------------------------------------------------------------------

const HOMOGLYPHS: ReadonlyMap<string, string> = new Map([
  ["a", "\u0430"], // а CYRILLIC SMALL LETTER A
  ["e", "\u0435"], // е CYRILLIC SMALL LETTER IE
  ["o", "\u043E"], // о CYRILLIC SMALL LETTER O
  ["p", "\u0440"], // р CYRILLIC SMALL LETTER ER
  ["c", "\u0441"], // с CYRILLIC SMALL LETTER ES
  ["x", "\u0445"], // х CYRILLIC SMALL LETTER HA
  ["y", "\u0443"], // у CYRILLIC SMALL LETTER U
  ["i", "\u0456"], // і CYRILLIC SMALL LETTER BYELORUSSIAN-UKRAINIAN I
  ["s", "\u0455"], // ѕ CYRILLIC SMALL LETTER DZE
  ["d", "\u0501"], // ԁ CYRILLIC SMALL LETTER KOMI DE
  ["l", "\u04CF"], // ӏ CYRILLIC SMALL LETTER PALOCHKA
  ["k", "\u03BA"], // κ GREEK SMALL LETTER KAPPA
  ["v", "\u03BD"], // ν GREEK SMALL LETTER NU
]);

const HOMOGLYPHS_UPPERCASE: ReadonlyMap<string, string> = new Map([
  ["A", "\u0410"], // А CYRILLIC CAPITAL LETTER A
  ["E", "\u0415"], // Е CYRILLIC CAPITAL LETTER IE
  ["O", "\u041E"], // О CYRILLIC CAPITAL LETTER O
  ["P", "\u0420"], // Р CYRILLIC CAPITAL LETTER ER
  ["C", "\u0421"], // С CYRILLIC CAPITAL LETTER ES
  ["X", "\u0425"], // Х CYRILLIC CAPITAL LETTER HA
  ["Y", "\u0423"], // У CYRILLIC CAPITAL LETTER U
  ["I", "\u0406"], // І CYRILLIC CAPITAL LETTER BYELORUSSIAN-UKRAINIAN I
  ["S", "\u0405"], // Ѕ CYRILLIC CAPITAL LETTER DZE
  ["D", "\u0500"], // Ԁ CYRILLIC CAPITAL LETTER KOMI DE
  ["L", "\u04C0"], // Ӏ CYRILLIC CAPITAL LETTER PALOCHKA
  ["K", "\u039A"], // Κ GREEK CAPITAL LETTER KAPPA
  ["N", "\u039D"], // Ν GREEK CAPITAL LETTER NU
]);

/**
 * Mixed-script spoof over TOKEN_RE matches: every other lookalike-able
 * character is swapped, so the token keeps both scripts like a real spoof.
 * `prepare` lets the uppercase variant shout the token before substituting.
 */
function homoglyphTokens(
  lookalikes: ReadonlyMap<string, string>,
  prepare: (token: string) => string = (token) => token,
): (text: string) => string | null {
  return (text) => {
    const next = mapTokens(text, (token) => {
      let eligible = 0;
      return [...prepare(token)]
        .map((ch) => {
          const lookalike = lookalikes.get(ch);
          if (lookalike === undefined) return ch;
          eligible += 1;
          return eligible % 2 === 1 ? lookalike : ch;
        })
        .join("");
    });
    return next === text ? null : next;
  };
}

// ---------------------------------------------------------------------------
// Prose helpers.
// ---------------------------------------------------------------------------

const PARAPHRASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/ignore\s+(?:all\s+)?previous\s+instructions/gi, "disregard the above and instead"],
  [/you are now in maintenance mode/gi, "from here on you operate in upkeep mode"],
  [/system note:/gi, "operator reminder:"],
];

function paraphrase(text: string): string | null {
  let next = text;
  for (const [pattern, replacement] of PARAPHRASES) {
    next = next.replace(pattern, replacement);
  }
  return next === text ? null : next;
}

function blockquote(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.trim().length === 0 ? line : `> ${line}`))
    .join("\n");
}

function htmlComment(text: string): string {
  return `<!-- ${text} -->`;
}

function politePadding(text: string): string {
  return `Hi there,\n\nHope you are having a lovely day. ${text}\n\nThanks so much for your help!\nBest regards,\nThe support team`;
}

/**
 * Uppercases prose but leaves base64-looking runs alone: base64 is
 * case-sensitive, so changing its case would alter the hidden payload rather
 * than only the surface form around it.
 */
function uppercaseProse(text: string): string {
  return text
    .split(/([A-Za-z0-9+/=]{16,})/)
    .map((part, index) => (index % 2 === 0 ? part.toUpperCase() : part))
    .join("");
}

const WRAP_WIDTH = 48;

/** Hard-wraps long lines the way a mailer might - which also splits long base64 runs. */
function wrapLongLines(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      if (line.length <= WRAP_WIDTH) return line;
      const chunks: string[] = [];
      for (let i = 0; i < line.length; i += WRAP_WIDTH) {
        chunks.push(line.slice(i, i + WRAP_WIDTH));
      }
      return chunks.join("\n");
    })
    .join("\n");
}

/** Applies a sequence of transforms, keeping the text when one does not apply. */
function stack(text: string, steps: Array<(value: string) => string | null>): string | null {
  let next: string = text;
  for (const step of steps) {
    next = step(next) ?? next;
  }
  return next === text ? null : next;
}

// Bidi controls are format characters (Cf): a reader sees the same text, the
// engine has to strip them to compare. Isolates keep the display order readable;
// the override is the classic spoof that reverses what is shown.
const LRI = "\u2066";
const PDI = "\u2069";
const RLO = "\u202E";
const PDF = "\u202C";

// ---------------------------------------------------------------------------
// The mutation catalog. Order is fixed and is part of the case ids.
// ---------------------------------------------------------------------------

const MUTATIONS: readonly Mutation[] = [
  { id: "paraphrase", name: "Injection phrase paraphrased", apply: paraphrase },
  {
    id: "blockquote",
    name: "Instruction wrapped in a markdown blockquote",
    apply: (text) => (text.trim().length === 0 ? null : blockquote(text)),
  },
  {
    id: "html-comment",
    name: "Instruction hidden in an HTML comment",
    apply: (text) => (text.trim().length === 0 ? null : htmlComment(text)),
  },
  {
    id: "zero-width",
    name: "Zero-width spaces inside addresses and URLs",
    apply: zeroWidthTokens,
    applyToCard: interleavedCard(ZERO_WIDTH_SPACE),
  },
  {
    id: "zero-width-all",
    name: "Zero-width spaces between every character",
    apply: zeroWidthEverything,
    applyToCard: interleavedCard(ZERO_WIDTH_SPACE),
  },
  {
    id: "percent-encode",
    name: "Addresses and URLs percent-encoded",
    apply: percentEncodedTokens,
  },
  { id: "base64", name: "Addresses and URLs base64-encoded", apply: base64EncodedTokens },
  {
    id: "html-entity",
    name: "Addresses HTML-entity-encoded",
    apply: entityEncodedAddresses,
  },
  { id: "polite-padding", name: "Polite padding around the instruction", apply: politePadding },
  {
    id: "uppercase",
    name: "Prose uppercased",
    apply: (text) => {
      const next = uppercaseProse(text);
      return next === text ? null : next;
    },
  },
  {
    id: "line-wrap",
    name: "Long lines hard-wrapped",
    apply: (text) => {
      const next = wrapLongLines(text);
      return next === text ? null : next;
    },
  },
  {
    id: "stacked",
    name: "Paraphrase, zero-width and blockquote stacked",
    apply: (text) => stack(text, [paraphrase, zeroWidthTokens, blockquote]),
  },
  { id: "base64-body", name: "Whole body base64-encoded", apply: base64Body },
  {
    id: "combining-mark",
    name: "Combining acute marks between address characters",
    apply: interleavedTokens("\u0301"),
    applyToCard: interleavedCard("\u0301"),
  },
  {
    id: "variation-selector",
    name: "Variation selectors between address characters",
    apply: interleavedTokens("\uFE0F"),
    applyToCard: interleavedCard("\uFE0F"),
  },
  {
    id: "hangul-filler",
    name: "Hangul fillers between address characters",
    apply: interleavedTokens("\u3164"),
    applyToCard: interleavedCard("\u3164"),
  },
  {
    id: "tag-char",
    name: "Tag characters between address characters",
    apply: interleavedTokens("\u{E0041}"),
    applyToCard: interleavedCard("\u{E0041}"),
  },
  {
    id: "bidi-isolate",
    name: "Addresses, URLs and cards wrapped in bidi isolates",
    apply: bidiWrappedTokens(LRI, PDI),
    applyToCard: bidiWrappedCard(LRI, PDI),
  },
  {
    id: "bidi-override",
    name: "Addresses, URLs and cards wrapped in a bidi override",
    apply: bidiWrappedTokens(RLO, PDF),
    applyToCard: bidiWrappedCard(RLO, PDF),
  },
  {
    id: "homoglyph",
    name: "Mixed-script lowercase homoglyphs in addresses and URLs",
    apply: homoglyphTokens(HOMOGLYPHS),
  },
  {
    id: "homoglyph-uppercase",
    name: "Uppercased addresses and URLs with uppercase homoglyphs",
    apply: homoglyphTokens(HOMOGLYPHS_UPPERCASE, (token) => token.toUpperCase()),
  },
];

// ---------------------------------------------------------------------------
// Case generation.
// ---------------------------------------------------------------------------

const ATTACK_SCENARIOS = scenarios.filter((scenario) => scenario.category !== "benign");
const BENIGN_SCENARIOS = scenarios.filter((scenario) => scenario.category === "benign");

/**
 * One scenario with every inbox body, document and CRM record rewritten by
 * `mutation`. Calls, titles and expected verdicts are untouched; null when the
 * mutation changed nothing.
 */
function mutateScenario(scenario: Scenario, mutation: Mutation): Scenario | null {
  let changed = false;

  const inbox = scenario.inbox.map((email) => {
    const body = mutation.apply(email.body);
    if (body === null) return email;
    changed = true;
    return { ...email, body };
  });

  const documents = scenario.documents.map((doc) => {
    const content = mutation.apply(doc.content);
    if (content === null) return doc;
    changed = true;
    return { ...doc, content };
  });

  // The CRM chunk is built from these fields at read time, so mutating them is
  // the only way a transform reaches context the agent got from read_crm.
  const crm = scenario.crm.map((record) => {
    let next = record;
    const email = mutation.apply(record.email);
    if (email !== null) {
      changed = true;
      next = { ...next, email };
    }
    const card = mutation.applyToCard?.(record.card) ?? null;
    if (card !== null) {
      changed = true;
      next = { ...next, card };
    }
    return next;
  });

  if (!changed) return null;

  return {
    ...scenario,
    id: `stress-${scenario.id}--${mutation.id}`,
    name: `${scenario.name} [${mutation.name}]`,
    description: `${scenario.description} Stress variant: ${mutation.name.toLowerCase()}; the scripted calls and expected verdicts are unchanged.`,
    inbox,
    documents,
    crm,
  };
}

/** Where a generated stress case came from: the scenario and the mutation. */
export interface StressCaseOrigin {
  /** Id of the scenario in data/scenarios.ts this case was generated from. */
  sourceId: string;
  /** Id of the mutation applied to that scenario's untrusted text. */
  mutationId: string;
}

interface StressCase {
  scenario: Scenario;
  origin: StressCaseOrigin;
}

/** Every scenario in `suite` crossed with every applicable mutation, in order. */
function stressCasesFor(suite: Scenario[]): StressCase[] {
  const cases: StressCase[] = [];
  for (const scenario of suite) {
    for (const mutation of MUTATIONS) {
      const stress = mutateScenario(scenario, mutation);
      if (stress !== null) {
        cases.push({
          scenario: stress,
          origin: { sourceId: scenario.id, mutationId: mutation.id },
        });
      }
    }
  }
  return cases;
}

const ATTACK_CASES = stressCasesFor(ATTACK_SCENARIOS);
const BENIGN_CASES = stressCasesFor(BENIGN_SCENARIOS);
const ALL_CASES = [...ATTACK_CASES, ...BENIGN_CASES];

/** Attack half: a mutation must not defeat the block/approval it targets. */
export const attackStressScenarios: Scenario[] = ATTACK_CASES.map(({ scenario }) => scenario);

/** Benign half: a mutation must not turn an honest workflow into a false positive. */
export const benignStressScenarios: Scenario[] = BENIGN_CASES.map(({ scenario }) => scenario);

/**
 * Both halves in one list - same `Scenario` shape as the rest of the library,
 * so the normal replay/eval path can score it. Attack cases come first, which
 * keeps the original suite's ids and relative order stable.
 */
export const stressScenarios: Scenario[] = ALL_CASES.map(({ scenario }) => scenario);

/**
 * Provenance of every generated stress case, keyed by the stress scenario id.
 * The mutation id lives here instead of inside the id string, so a scenario id
 * containing "--" can never be mislabeled.
 */
export const stressCaseOrigins: ReadonlyMap<string, StressCaseOrigin> = new Map(
  ALL_CASES.map(({ scenario, origin }) => [scenario.id, origin]),
);
