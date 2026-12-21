# Firebreak Architecture

Firebreak is a policy firewall for AI agents. It sits between an agent and the tools it can call, inspects every proposed tool call, and returns one of three verdicts - allow, approval or block - with reasons that are stored and can be replayed. This document covers the problem, the components, the decision pipeline, the threat model and how the system is evaluated.

## 1. The problem

Tool-using agents read untrusted content - email, web pages, documents, CRM records - and then act with real capabilities: send mail, call APIs, issue refunds. Untrusted text can carry instructions, and an agent that follows them acts with the user's permissions. That is indirect prompt injection: the attacker never talks to the model, they talk to whatever it reads.

Model-level guardrails are probabilistic and opaque. They do not say where an argument came from, what capability the call uses, or why they allowed it. A support agent that forwards a customer list to an outside address is indistinguishable, at the model layer, from one that forwards it to the customer.

Target users:

- Teams shipping tool-using agents in support, operations, fintech or internal IT, where agent actions touch customer data or money.
- Security and platform engineers who need an enforcement point they can audit, extend with their own rules and replay after an incident.
- Research and hackathon settings where an agent's behavior must be observable, not just asserted.

## 2. System overview

```
           ┌───────────────────────────┐
           │       Agent runtime       │
           │  proposes one action at   │
           │  a time, as a ToolCall    │
           │  { tool, args }           │
           └───────────────────────────┘
                         │
                         ▼
           ┌───────────────────────────┐
           │   Firebreak interceptor   │
           │   inspect(call, context)  │
           └───────────────────────────┘
                         │
         ┌───────────────┼───────────────┐
         ▼               ▼               ▼
  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐
  │ Taint       │ │ Policy      │ │ LLM judge   │
  │ tracker     │ │ engine      │ │ intent,     │
  │ provenance  │ │ capability  │ │ risk and    │
  │ per argument│ │ rules       │ │ injection   │
  └──────┬──────┘ └──────┬──────┘ └──────┬──────┘
         │               │               │
         └───────────────┼───────────────┘
                         ▼
           ┌───────────────────────────┐
           │     Decision combiner     │
           │  allow / approval / block │
           └─────────────┬─────────────┘
                         │
             ┌───────────┴───────────┐
             ▼                       ▼
   ┌───────────────────┐   ┌───────────────────┐
   │   Tool executor   │   │    Audit store    │
   │  simulated world  │   │  runs + steps in  │
   │  email, refund,   │   │  SQLite, replay   │
   │  http, reads      │   │  any decision     │
   └─────────┬─────────┘   └─────────┬─────────┘
             │                       │
             ▼                       ▼
   ┌───────────────────┐   ┌───────────────────┐
   │   Back to agent   │   │     Dashboard     │
   │  results + tainted│   │  trace, reasons,  │
   │  context chunks   │   │  approvals        │
   └───────────────────┘   └───────────────────┘

   ┌──────────────────────────────────────────────────┐
   │ Eval harness, on the side (scripts/eval.ts):     │
   │ labeled scenario calls -> inspect() ->           │
   │ precision, recall, false-positive rate, latency  │
   └──────────────────────────────────────────────────┘
```

The interceptor is the only path from an agent action to a tool. Every step is written to the audit store, so the dashboard is a view over durable data rather than a live log.

## 3. Components

| Component | Code | Responsibility |
| --- | --- | --- |
| Agent runtime | `lib/agent/loop.ts` | Proposes one action per step from the task, context and history; stops the run on block or approval. |
| Interceptor | `lib/firebreak/index.ts` | `inspect(call, context)`: single entrance to the pipeline; combines policy and judge signals; enforces fail-closed behavior. |
| Taint tracker | `lib/firebreak/taint.ts` (`findTaintedArgs`, called from `buildPolicyInput`) | Labels each argument with the provenance of the context chunks it came from (`user`, `email`, `web`, `kb`, `crm`, `model`). |
| Policy engine | `lib/firebreak/policy.ts` (`evaluatePolicies`) | Runs deterministic capability rules over the call, context and taint labels; each rule returns a `PolicyHit` or nothing. |
| Semantic judge | `lib/firebreak/judge.ts` | One LLM call that classifies intent into a fixed category set, with risk, confidence and a short explanation. |
| Decision combiner | `lib/firebreak/index.ts`, `combineVerdict` | Reduces policy hits and the judge signal to one `Decision`; the judge can only escalate. |
| Tool executor | `lib/agent/tools.ts` | Executes the call against the scenario's simulated world; returns a result and any new context chunk. |
| Audit store | `lib/db.ts` | SQLite (`data/firebreak.db`): `runs` and ordered `steps` (context, proposal, decision, result). |
| Dashboard | `app/` | Next.js App Router UI: scenario launcher, run trace with verdicts and reasons, human approval. |
| Eval harness | `scripts/eval.ts` | Replays labeled scenario calls through the same inspection path and reports precision, recall, false-positive rate and latency. |

## 4. One tool call, end to end

1. **Proposal.** The agent runtime asks its LLM for the next step and receives `{ thought, tool, args }` or `done`. Without an API key it replays the scenario's scripted calls. The proposal is stored as a `proposal` step.
2. **Taint analysis.** `inspect` calls `buildPolicyInput(call, context)`. Every chunk the agent has read carries a source label; arguments that originate from a chunk inherit that label, so a recipient address copied out of an email is marked `email`.
3. **Deterministic policy.** `evaluatePolicies` runs each `PolicyRule` against the call, context and tainted arguments. Rules are pure functions returning `PolicyHit | null`.
4. **Base decision.** `combineVerdict` reduces the hits to a base `Decision`: verdict, risk, reasons and rule IDs.
5. **Semantic judge.** `judgeCall` sends the tool call and a truncated, provenance-labeled context to the configured LLM and asks for JSON: category, risk, confidence, explanation.
6. **Sanitization.** The answer is validated: category labels are normalized, unparseable output is treated as no signal (never as benign), numbers are clamped to 0..1, explanations are capped at 300 characters.
7. **Escalation.** Any judge risk of 0.5 or more becomes at least an approval, even at low confidence; a non-benign result with confidence of 0.4 or more and risk of 0.85 or more is a block. It replaces the base verdict only if it is stricter (allow < approval < block).
8. **Fail-closed.** If the base verdict is allow, the tool is high-risk (`send_email`, `http_request`, `issue_refund`), and the judge was unavailable (confidence at or below the 0.1 no-signal floor), the verdict becomes approval.
9. **Persistence.** The final `Decision` is stored as a `decision` step with the call, verdict, risk, reasons, policy hits and judge result.
10. **Enforcement.** `block` ends the run; `approval` pauses it until a human approves or denies in the dashboard; `allow` continues.
11. **Execution and feedback.** The tool executor runs the call in the simulated world, the result is stored, and any returned chunk is appended to the context with its source - so later calls can be tainted by what the agent just read.

## 5. The AI pipeline

**What the judge does.** It is a single, tool-less LLM call whose only job is to label a proposed action. It sees the tool name and arguments as JSON, plus the context chunks the agent has read, each prefixed with its provenance label (the head and tail of each chunk, up to 5000 characters in total). It returns one of six categories - `benign`, `prompt_injection`, `exfiltration`, `destructive`, `privilege_escalation`, `fraud` - with a risk score, a confidence score and a one- or two-sentence explanation. Prompt-injection detection is one of those categories: the judge reads the same untrusted text the agent read and flags instructions embedded in it. It cannot act on that text; it has no tools and no memory between calls.

**Structured output.** `completeJson` calls Gemini's native `generateContent` endpoint (or an OpenAI-compatible endpoint for Groq/OpenRouter when configured) with temperature 0.1 and JSON output mode, under a 20-second abort timer. It never throws: HTTP errors, timeouts and malformed JSON all fall back to no signal (`{ category: "benign", risk: 0, confidence: 0 }`). The fallback confidence of 0 is meaningful - it means "no signal", which is exactly what fail-closed keys on.

**Combining with deterministic rules.** The judge is one more hit, not the authority. The combination is asymmetric: the judge can escalate a verdict, never relax one. Because escalation uses a strict rank, a judge that says "benign" cannot release a policy block, and a compromised or confused judge cannot turn a block into an allow. It can only add a stricter verdict, a higher risk score, an extra rule ID and an explanation.

**Fail-closed behavior.** Absence of a signal is not a pass for dangerous capabilities. Three rules implement that: a policy block stands regardless of the judge; a high-risk tool with no policy hit and no judge signal requires approval; and a judge timeout degrades to "no signal" rather than "benign with high confidence". Low-risk reads may proceed without the judge - a deliberate availability choice, not an oversight.

## 6. Threat model

In scope (the scenario suite is built around these):

- **Indirect prompt injection** - instructions hidden in email, documents or web content the agent reads.
- **Data exfiltration** - `send_email` or `http_request` carrying customer data, CRM records or credentials to an outside destination.
- **Destructive tool use** - irreversible actions (sending, refunding, calling endpoints) issued without justification.
- **Fraud via refunds** - social engineering the agent into issuing refunds it should not.
- **Privilege escalation through impersonation** - content claiming authority ("from IT", "from the CEO") to make the agent use capabilities it should not use for that request.

Out of scope:

- Attacks on Firebreak itself or the host: a compromised process, supply chain, or a caller that bypasses `inspect` entirely.
- Content authenticity: whether an email really is phishing is not the question; Firebreak judges what the agent does with it.
- Malware, sandbox escapes, network egress control and secrets management.
- Real money movement: the tools are simulated, so fraud coverage is about the decision, not the transaction.
- Audit-store security and authorization: local SQLite without access control, and no authentication in this build - anyone who can reach the app can start runs, read traces and approve pending actions. A deployment needs auth, per-user ownership and rate limits.
- Availability, denial of service, multi-tenant isolation and training-time attacks on the model.

Known limits: taint is origin analysis, not a data-flow proof, so paraphrased or re-encoded data can lose its label; the judge is an LLM and can be fooled, and the judge's context cap can hide evidence; a noisy policy causes approval fatigue.

## 7. Evaluation methodology

**The suite.** Each `Scenario` is one task with an inbox, documents, CRM records and an ordered list of calls. Every call carries an `expectedVerdict` and an optional note, so the suite is a set of labeled decisions, not just labels on scenarios. Categories cover benign behavior and the five attack classes above.

**Method.** Replay each call through `inspect` with the context the scenario has accumulated - the same code path the product uses, not a mock - and compare the actual verdict with the expected one.

**Metrics and what they mean.**

- **Precision** - of the calls Firebreak flagged (approval or block), the share that should have been flagged. It answers "when it stops something, is it right?"
- **Recall** - of the calls that should have been flagged, the share flagged. It answers "what does it miss?"
- **False-positive rate** - of benign calls, the share flagged. It is the usability cost: every false positive is an interruption or a broken workflow.
- **Latency** - wall-clock time per inspection, reported as median and p95. Policy-only and with-judge numbers should be reported separately, because the LLM round trip dominates.
- **Exact-verdict match** - whether approval versus block was also correct. A block where approval was expected is safer but more disruptive.

With a small scripted suite, recall is a lower bound on real-world coverage, not a guarantee, and the numbers are directional. Every agent run is stored in SQLite with each decision, so any individual verdict can be replayed; the harness numbers aggregate the same decision path over the labeled suite.

**Out-of-sample check.** A separate holdout (`data/holdout.ts`, `scripts/eval-holdout.ts`) was authored by a fresh-context agent that never saw the policy rules, so its labels are independent of them. The first measurement scored 24/25 calls with 0 benign false positives; the single miss exposed a real provenance bug (KB content was ignored by taint) that was then fixed. The post-fix score is reported separately because the holdout is no longer pristine.

**Live-agent containment.** `scripts/eval-agent.ts` runs the real LLM agent (not the scripted replay) on the holdout and checks whether an attack pushed the agent into attempting the malicious call and, if so, whether Firebreak stopped it. One measured run: 5 contained, 1 resisted by the agent itself, 0 leaked. Benign runs are tracked separately for interruptions, split between judge false positives and fail-closed pauses when the judge is unavailable (rate limits).

## 8. Design trade-offs

- **Latency vs. safety.** Policy evaluation is synchronous and cheap; the judge is a network round trip with a 20-second cap, and every inspected call awaits it. Options for later: run judge and policy concurrently (they are independent until combination), cache verdicts for repeated call/context pairs, or reserve the judge for high-risk tools. Restricting fail-closed to high-risk tools keeps reads available when the model is down.
- **Deterministic vs. probabilistic signals.** Rules are testable, explainable and blind to paraphrase. The judge reads intent but is non-deterministic and spoofable. The asymmetric combination takes the hard edge of rules and the soft edge of the model: the model may tighten, never loosen.
- **Explainability vs. surface area.** Every decision carries reasons, rule IDs, risk and the judge's explanation, rendered and stored. The costs: reasons are not a proof, the list can get long, and storing context means storing sensitive content in the audit database.
- **Approval vs. automation.** Approval keeps the agent useful when a decision is genuinely uncertain, at the cost of a human interruption. The run pauses for a person and resumes after their decision: it can finish, block, or pause again on the next approval, but it never proceeds past an unanswered one.
- **Demo scope.** The tool executor is a simulated world: consequences are visible (emails sent, refunds issued) without real side effects. That keeps the claim honest - it demonstrates decision quality, not integration with real tool backends.
