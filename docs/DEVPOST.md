# Devpost submission - every field, copy-paste ready

ForgeHacks December 2026 · Track: **AI + Cybersecurity** · Deadline: **Dec 27, 2026, 12:00 PM ET**

The hackathon's required submission items (from the official rules):
1. Project title and short description
2. Track selection
3. Public demo video, 3 minutes or less, on YouTube/Vimeo
4. GitHub repository with source code and a clear README
5. Written description covering: problem statement and target users; technical approach and how AI was used; real-world impact; (if built on an existing project) what was added during the hackathon
6. Screenshots, architecture diagram, or deployment link (recommended)

---

## 1. Project name

```
Firebreak
```

## 2. Short description / elevator pitch

```
The policy firewall for AI agents: provenance-aware, deterministic, explainable.
```

## 3. Track

**AI + Cybersecurity**

## 4. Demo video

```
https://youtu.be/YzQERKMN-y0
```

(2:10, captioned, 1080p - under the 3-minute cap)

## 5. Code repository

```
https://github.com/Rantax-Shavesh/firebreak
```

## 6. Thumbnail / cover image

Upload `docs/thumbnail.png` (1280x720). Alternative: `docs/screenshots/01-dashboard.png`.

## 7. Built with (tags)

```
Next.js, TypeScript, SQLite, Google Gemini API, Vitest, Node.js, CSS Modules, GitHub Actions
```

## 8. About the project (paste the markdown below)

```markdown
## Problem statement and target users

AI agents are being given real capabilities - reading email, touching customer records, calling APIs, moving money. The moment an agent reads untrusted text, prompt injection turns that text into instructions. Existing guardrails are "ask the model to be careful", which is probabilistic and unexplainable.

Target users: developers and security teams deploying agents that can take actions, and the people whose data those agents touch.

## What it does

Firebreak intercepts every tool call an agent proposes and decides **allow / approval / block**:

- it tracks where each argument came from (taint tracking across trusted and untrusted sources),
- it applies deterministic capability policies (tainted recipients, HTTP exfiltration, refund limits, CRM data egress, destructive HTTP mutations, confidential-document egress),
- it asks an LLM judge to classify the action's intent as one more signal (escalate-only, never downgrade),
- it fails closed, pauses for human approval when needed, and explains every verdict in a replayable dashboard.

## Technical approach and how AI was used

Next.js 16 + TypeScript; SQLite (node:sqlite) for the audit log; a simulated tool world (email, docs, CRM, HTTP, refunds); the Gemini API for the semantic judge; Vitest for the engine tests; a labeled scenario suite drives an eval harness reporting precision, recall, false-positive rate and latency.

The LLM is a *semantic judge*, not the decision maker: structured JSON output, sanitized, combined with deterministic rules that can override it. The agent itself is also LLM-driven when a key is configured, with a scripted replay fallback so the demo always works.

## Real-world impact

Prompt injection is the top risk for agentic deployments. Firebreak makes the decision explicit, explainable and fail-closed, and every verdict is persisted and replayable - useful both as a product and as a reference design for "AI as one signal inside a deterministic boundary".

## What was added during the hackathon

The whole project was built from scratch during ForgeHacks December 2026 - no pre-existing code.

## Results

25 scenarios / 51 tool calls: deterministic policy 100% accuracy with replay context (maximal-context upper bound also 100%). One live judge run (gemini-3.5-flash-lite, Dec 21 2026): 100% accuracy, 100% recall, 0% benign false positives - a single stochastic sample; repeat runs vary but have always caught every attack. Two separately authored holdout suites scored 24/25 and 29/31 before tuning, and each exposed a real bug that was then fixed. A 902-call mutation stress suite (zero-width, bidi, homoglyph, encodings) passes with zero verdict failures.

## What we learned

Probabilistic filters are not a security boundary on their own. The useful pattern is layered: deterministic, provenance-aware policy first, AI as an explainable escalation signal, and a human approval path for the ambiguous middle.

## What's next

Policy authoring UI, more tool ecosystems, signed audit logs, multi-agent taint propagation.

## Links

- Demo video: https://youtu.be/YzQERKMN-y0
- Code: https://github.com/Rantax-Shavesh/firebreak
- Architecture: https://github.com/Rantax-Shavesh/firebreak/blob/main/docs/ARCHITECTURE.md
```

## 9. Try it out links (if the form has them)

| Label | URL |
|---|---|
| Demo video | https://youtu.be/YzQERKMN-y0 |
| Source code | https://github.com/Rantax-Shavesh/firebreak |

## 10. Eligibility / admin fields (you answer these)

- Submitter / team: **solo** (Rantax-Shavesh)
- Student status and age questions: yours to fill
- Country/timezone: yours
- Anything about sponsor tools you used: optional, skip unless true

## 11. Pre-submit check

- [ ] Video is not private (public or unlisted) and plays
- [ ] Repo is public and the README renders
- [ ] Track is AI + Cybersecurity
- [ ] Every required field is filled
- [ ] Submitted before Dec 27, 12:00 PM ET

## 12. Additional Devpost questions

### How does your project use AI?

```
Firebreak uses Google's Gemini API (gemini-3.5-flash-lite) as a semantic judge: for every tool call an AI agent proposes, the model classifies the action's intent (benign, prompt injection, exfiltration, destructive, privilege escalation or fraud) and returns a risk score, a confidence and a short explanation as structured JSON. The LLM is deliberately only one signal - deterministic provenance-aware policy runs first, and the judge can escalate a verdict but never downgrade one. When an API key is configured, the agent itself is also LLM-driven: Gemini plans each next tool call from the task and the context it has read, with a scripted replay fallback so the demo always runs. Around that we use taint tracking for data provenance, fail-closed combination, human-in-the-loop approvals, and an eval harness with labeled scenarios, blind holdout suites and a mutation stress suite.
```

### Did you build on an existing project? If so, what did you add during the hackathon?

```
No
```
