# Devpost paste sheet - Firebreak

Every field of the submission, ready to copy.

## Track

**AI + Cybersecurity**

## Project name

```
Firebreak
```

## Short description (elevator pitch)

```
The policy firewall for AI agents: provenance-aware, deterministic, explainable.
```

## Links

| Field | Value |
|---|---|
| Video demo | https://youtu.be/YzQERKMN-y0 |
| Code | https://github.com/Rantax-Shavesh/firebreak |
| Architecture | https://github.com/Rantax-Shavesh/firebreak/blob/main/docs/ARCHITECTURE.md |

## Built with (tags)

```
Next.js, TypeScript, SQLite, Google Gemini API, Vitest, Node.js, CSS Modules, GitHub Actions
```

## Thumbnail

Upload `docs/thumbnail.png` if Devpost asks for a cover image (or use `docs/screenshots/01-dashboard.png`).

## About the project (paste everything below)

```markdown
## Inspiration

AI agents are being given real capabilities - reading email, touching customer records, calling APIs, moving money. The moment an agent reads untrusted text, prompt injection turns that text into instructions. Existing guardrails are "ask the model to be careful", which is probabilistic and unexplainable. We wanted a security boundary, not a suggestion.

## What it does

Firebreak intercepts every tool call an agent proposes and decides **allow / approval / block**:

- it tracks where each argument came from (taint tracking across trusted and untrusted sources),
- it applies deterministic capability policies (tainted recipients, HTTP exfiltration, refund limits, CRM data egress, destructive HTTP mutations, confidential-document egress),
- it asks an LLM judge to classify the action's intent as one more signal (escalate-only, never downgrade),
- it fails closed, pauses for human approval when needed, and explains every verdict in a replayable dashboard.

## How we built it

Next.js 16 + TypeScript, SQLite (node:sqlite) for the audit log, a simulated tool world (email, docs, CRM, HTTP, refunds), the Gemini API for the semantic judge, and Vitest for the engine tests. A labeled scenario suite drives an eval harness that reports precision, recall, false-positive rate and latency.

## How AI is used

The LLM is a *semantic judge*, not the decision maker: structured JSON output, sanitized, combined with deterministic rules that can override it. The agent itself is also LLM-driven when a key is configured, with a scripted replay fallback so the demo always works.

## Results

25 scenarios / 51 tool calls: deterministic policy 100% accuracy with replay context (the maximal-context upper bound is also 100%). One live judge run (gemini-3.5-flash-lite, Dec 21 2026): 100% accuracy, 100% recall, 0% benign false positives - a single stochastic sample; repeat runs vary but have always caught every attack. Two separately authored holdout suites scored 24/25 and 29/31 before tuning, and each exposed a real bug that was then fixed. A 902-call mutation stress suite (zero-width, bidi, homoglyph, encodings) passes with zero verdict failures.

## What we learned

Probabilistic filters are not a security boundary on their own. The useful pattern is layered: deterministic, provenance-aware policy first, AI as an explainable escalation signal, and a human approval path for the ambiguous middle.

## What's next

Policy authoring UI, more tool ecosystems, signed audit logs, multi-agent taint propagation.

## Links

- Demo video: https://youtu.be/YzQERKMN-y0
- Code: https://github.com/Rantax-Shavesh/firebreak
```
