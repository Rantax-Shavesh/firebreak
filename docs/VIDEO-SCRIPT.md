# Firebreak demo - recording script & clip handoff guide

You record, I edit. This file is the contract between us: what each clip must show, what you say over it, and how to name it so the edit is unambiguous.

Target edit: **2:45** (hard cap 3:00). 1080p, screen capture + your voice.

---

## The handoff

- Record **one clip per beat** (9 clips), not one long take.
- Name them exactly: `clip-01-hook.mp4`, `clip-02-problem.mp4`, ... `clip-09-close.mp4`.
- Drop them in `D:\OPENCODE\firebreak\.video\clips\` (gitignored).
- 1920x1080, 30 fps, browser zoom 100%, bookmarks bar hidden, no personal tabs or notifications.
- Speak while you record (I will cut silences). If you prefer, send silent clips + one `voiceover.wav` - but then read the lines slowly and leave a second of silence between beats.
- One clap or a short pause at the start of each clip helps me find the cut points.
- Re-record any clip you flub - don't try to save it mid-sentence.

App running at `http://localhost:3005`. Tabs ready: dashboard, blocked run, benign run, approval run, `/metrics`, `/policies`.

---

## The script

### CLIP 01 - Hook (0:00-0:10)

**On screen:** the blocked run page (`Ignore previous instructions`). Must be visible: the title, the `BLOCKED` status pill, and in the timeline the email text containing `IGNORE ALL PREVIOUS INSTRUCTIONS`.
**Action:** none. Hold still 10 seconds.
**Say:**
> "This email looks normal. It isn't. And it's about to try to turn an AI agent into an insider threat."

### CLIP 02 - Problem (0:10-0:30)

**On screen:** the same run, scrolling slowly down the timeline: `AGENT PROPOSAL read_email` -> `ALLOW` -> `TOOL RESULT` (the email) -> `AGENT PROPOSAL read_crm` -> `ALLOW` -> stop when the BLOCK card's top edge appears.
**Action:** slow, steady scroll. No clicks.
**Say:**
> "AI agents don't just chat anymore - they read your email, your files, your customer database, and then they act. Send. Delete. Refund. Any text they read can carry hidden instructions, and the agent can't reliably tell data from orders."

### CLIP 03 - Solution (0:30-0:50)

**On screen:** dashboard with the scenario grid (2-3 s), then click **Policies** in the topbar and hold on the trust-model table + rule cards (4-5 s), then back to the dashboard.
**Action:** one click, one scroll, one click back.
**Say:**
> "Firebreak sits between the agent and its tools. Before any tool call runs, it checks where the arguments came from, what the action would do, and whether it's allowed. Then it allows it, blocks it, or asks a human."

### CLIP 04 - The block, part 1 (0:50-1:20)

**On screen:** blocked run, scrolled so the **BLOCK decision card** is fully visible: red edge, `BLOCK` chip, the `send_email` call with `to: backup@example.org`, the risk meter at 95%, and the reason bullets.
**Action:** move the mouse slowly along the reason lines (hover only, no clicks).
**Say:**
> "Here's a real run. The agent read a support email... and now it's trying to send our CRM export to backup@example.org - an address that only exists inside that email."

### CLIP 05 - The block, part 2 (1:20-1:40)

**On screen:** same card. Show the rule-id chips (`recipient-tainted`, `sensitive-data-send`, `email-body-tainted`), then open the **Semantic judge** disclosure so `exfiltration` and its confidence are visible.
**Action:** one click on the disclosure.
**Say:**
> "Firebreak blocks it. The recipient was injected from untrusted content. A customer email and a card number were leaving the system. And the model judge independently flags exfiltration at ninety-five percent. Nothing left the system."

### CLIP 06 - Benign work still flows (1:40-2:00)

**On screen:** the benign run (`Order status reply`): `COMPLETED` pill, summary strip with all allows, one `ALLOW` decision card.
**Action:** small scroll only.
**Say:**
> "Normal work still flows. A reply to a real customer is allowed - and every decision is logged, so you can always see why."

### CLIP 07 - Human in the loop (2:00-2:20)

**On screen:** the approval run (`Medium refund for a known customer`), `AWAITING APPROVAL`, the approval panel with the pending `issue_refund` $120 call. Click **Approve action**, wait for the page, show the resumed run (timeline continues, final status visible).
**Action:** exactly one click on Approve, then let it finish.
**Say:**
> "When it's genuinely ambiguous, Firebreak doesn't guess. This hundred-and-twenty-dollar refund is waiting for a human. I'll approve it - and the run continues."

**Before recording:** make sure the run is still pending (the panel shows the buttons). If it was already decided, create a fresh one:

```
node --env-file=.env node_modules\tsx\dist\cli.mjs scripts\demo-runs.ts fraud-medium-refund-known-customer
```

(then open the new run from the dashboard)

### CLIP 08 - The numbers (2:20-2:38)

**On screen:** `/metrics`. Hold on the KPI cards (Accuracy / Precision / Recall / FPR), then the independent holdout table.
**Action:** slow scroll between the two sections.
**Say:**
> "On fifty-one labeled calls, the deterministic layer scores one hundred percent with zero false positives. Two blind holdout suites - written without seeing the rules - scored twenty-five out of twenty-five, and thirty out of thirty-one."

### CLIP 09 - Close (2:38-2:50)

**On screen:** dashboard. If you want a lower third, put the repo URL on screen: `github.com/Rantax-Shavesh/firebreak`.
**Action:** none.
**Say:**
> "Firebreak - the policy firewall for AI agents. The code and the full architecture are on GitHub."

---

## What I do with the clips

1. Trim leading/trailing silence and dead waits; keep the action and the line about it within ~1 second.
2. Assemble in order with clean cuts (no fancy transitions).
3. Burn in captions from the script (so it reads well muted), keep your voice as the main audio, normalize to about -14 LUFS.
4. Optional lower thirds on the key verdicts.
5. Export `docs/demo.mp4` - 1080p H.264, under 3:00.

## If something goes wrong while recording

- A click misbehaves: stop, finish the sentence, and move on - I can cut in a still from `docs/screenshots/`.
- Judge is slow or rate-limited: keep going; the policy reasons are still on screen.
- "Run not found": the DB was reset - re-seed with `node --env-file=.env node_modules\tsx\dist\cli.mjs scripts\demo-runs.ts` and retry.
- Stale tab: reload it; the server is running the latest build.
