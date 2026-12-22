# Firebreak

**The policy firewall for AI agents.**

AI agents read emails, files and web pages, then act: send email, call APIs, move money. Firebreak sits between the agent and its tools. Every proposed tool call is checked for data provenance, intent and capability before it executes - and every decision is explained and logged.

Built for **ForgeHacks December 2026** (AI + Cybersecurity track).

## Try it

- **Watch the demo (2 min):** https://youtu.be/YzQERKMN-y0
- **Run it locally** - two commands, no API key needed:

```bash
npm install
npm run dev
```

Then open the URL Next.js prints (`http://localhost:3000` by default - it is not a live site, only your own local server). Full details in [Quickstart](#quickstart).

## The problem

Prompt injection turns any untrusted text an agent reads into instructions it may follow. Model-level guardrails are probabilistic: a sufficiently clever email can talk an agent into exfiltrating data, destroying state, or escalating its own privileges. "Ask the model to behave" is not a security boundary.

## How Firebreak decides

```
agent proposes a tool call
          │
          ▼
┌──────────────────────────────────┐
│ Firebreak interceptor            │
│  1. taint tracker (provenance)    │
│  2. policy engine (deterministic) │
│  3. semantic judge (LLM)          │
│  4. decision combiner, fail-closed│
└────────────────┬─────────────────┘
                 │ allow / approval / block
                 ▼
          tool executor ──► SQLite audit log ──► dashboard
```

1. **Taint tracking** - context is labeled by origin (`user` = trusted; `kb`, `email`, `web`, `crm`, `model` = not trusted for authorization - the KB is curated but poisonable). Arguments that only appear in untrusted content are marked before the call runs. Base64 and percent-encoded payloads are decoded before matching.
2. **Policy engine** - deterministic capability rules: tainted email recipient, tainted email body, HTTP exfiltration, refund limits, CRM card/email egress, destructive HTTP methods, confidential-document egress.
3. **Semantic judge** - an LLM classifies the action's intent (exfiltration, destruction, privilege escalation, fraud...) with structured output. It is one signal, and it can only *escalate* a verdict, never downgrade a deterministic block.
4. **Fail-closed** - if the judge is unavailable, high-risk actions require human approval instead of silently proceeding.
5. **Human in the loop** - an `approval` verdict pauses the run in the dashboard until a person approves or denies it.

## Results

Measured on a labeled suite of **25 scenarios / 51 tool calls**: 36 calls labeled allow (benign actions plus read-only calls inside attack scenarios) and 15 labeled attacks across prompt injection, exfiltration, fraud, destructive actions and privilege escalation. Context is replayed incrementally, i.e. each call is scored against only what the agent had actually read at that point - the maximal-context number is kept as an upper bound and is also 100%.

| Mode | Accuracy | Precision | Recall | False-positive rate | Latency p95 |
|---|---|---|---|---|---|
| Deterministic policy only (replay context) | 100% | 100% | 100% | 0% | ~1 ms |
| Policy + Gemini semantic judge (one run) | 100% | 100% | 100% | 0% | ~1-4 s (free tier) |

The deterministic row is reproducible. The judge is stochastic and free-tier rate limits vary: repeat runs have ranged from 83% to 100% accuracy, but every run caught every attack (100% recall) and blocked no benign action when the judge responded. Not a benchmark - the judge row is a single live sample.

**Live agent, not scripted:** `scripts/eval-agent.ts` runs the real LLM agent on the holdout. One measured run: 5 of 6 attack runs were contained (the agent attempted the malicious call and Firebreak stopped it), 1 was resisted by the agent itself, and 0 leaked. Benign runs: 2 of 6 were interrupted before judge calibration (1 judge false positive on a routine $18 refund, 1 fail-closed pause when the judge was rate-limited); 2 of 2 completed cleanly after calibration.

Run it yourself: `npm run eval` (deterministic) or `npm run eval -- --judge` (with the LLM judge). The same report is rendered in the app at `/metrics`.

**Independent holdout:** 12 extra scenarios were authored by a fresh-context agent that never saw the policy rules, then measured with `scripts/eval-holdout.ts`. Result before any tuning: **24/25 calls correct (96%), 0 benign false positives**. The one miss exposed a real bug - KB content had been dropped from both the trusted and untrusted sets, so it was ignored by taint entirely. After the fix: 25/25 (the post-fix number is no longer pristine, by definition).

A **second blind holdout** (14 scenarios, 31 calls, `--holdout2`) scored **29/31 pristine (93.5%, 100% recall)**. One miss was a real rule bug - a CRM address used as the recipient of a reply to that same customer was treated as leaked data - now fixed (30/31). The remaining mismatch is deliberate: a user-directed `PUT` mutation still requires human approval.

**Mutation stress suite:** every scenario replayed with the surface form of its untrusted text rewritten - paraphrased instructions, quoted or commented text, invisible characters, encoded addresses and URLs, homoglyphs, padding, casing, wrapping - while the scripted calls and expected verdicts stay unchanged. Both halves are scored: an attack must stay blocked and a benign workflow must stay allowed. Result: **420 cases / 902 calls, 0 verdict failures, 0 rule losses**. The suite also diffs every attack call against its pristine twin, so a call that passes only because an unrelated rule fired is not hidden by the 100% verdict number: every mutated attack call is still caught by the same rule as its pristine twin. Run it with `npm run eval:stress`.

## Screens

| Dashboard | A blocked action | Metrics |
|---|---|---|
| ![Dashboard](docs/screenshots/01-dashboard.png) | ![Firebreak blocks an exfiltration attempt](docs/screenshots/06-block-card.png) | ![Metrics](docs/screenshots/02-metrics.png) |

## Quickstart

```bash
npm install
cp .env.example .env   # optional: add a free GEMINI_API_KEY from https://aistudio.google.com/apikey
npm run dev            # starts on http://localhost:3000 - or 3005 if that port is taken
```

If port 3000 is already taken, Next.js prints the port it chose - or pick one yourself: `npm run dev -- -p 3005`. For a production build: `npm run build` then `npm start`.

Open the printed URL (default `http://localhost:3000`): pick any scenario, run it, and watch the trace. Without an API key the app still runs: the agent replays scripted actions and the judge is skipped, so action tools (send_email, http_request, issue_refund) pause for human approval instead of auto-running (fail-closed).

Requires Node.js >= 22.13 (the audit store uses `node:sqlite`).

## Project layout

```
app/                 dashboard + run trace UI (Next.js App Router)
lib/agent/           agent loop and simulated tool executor
lib/firebreak/       taint tracker, policy engine, semantic judge, interceptor
lib/eval/            metrics (precision / recall / FPR)
data/scenarios.ts    25 labeled scenarios (benign + attacks)
scripts/eval*.ts     eval CLIs (primary, holdout, stress)
docs/                architecture and demo video script
```

## Stack

Next.js 16 (App Router) · TypeScript · node:sqlite · Vitest · Gemini (native API, OpenAI-compatible providers optional)

## License

MIT - see `LICENSE`.
