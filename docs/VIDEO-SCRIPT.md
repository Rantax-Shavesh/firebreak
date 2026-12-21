# Firebreak - demo video script & recording guide

Target: **2:45** (hard cap 3:00). Format: screen recording + voiceover. One person, eight short clips, stitched.

---

## Before you record

- [ ] App running: from `D:\OPENCODE\firebreak`, `npm run dev` (or `npm start` after a build). The seeded browser session uses `http://localhost:3005`.
- [ ] Browser: 1920x1080 window, zoom 100%, bookmarks bar hidden, no personal tabs.
- [ ] Tabs ready (in this order): blocked run, benign run, approval run, `/metrics`, `/policies`, dashboard.
- [ ] Recorder: OBS Studio (or ShareX / Xbox Game Bar). 1080p, 30 fps, mic on a separate track if you can.
- [ ] Mic close to your mouth, quiet room, one test recording to check levels.
- [ ] Read each beat's voiceover out loud once before recording it - rewrite any line you stumble on. Your words beat mine.

**Golden rule:** record one clip per beat, not one long take. You can always cut a bad clip.

---

## The script

### Beat 1 - Hook (0:00-0:10)

**On screen:** the blocked run, scrolled to the email with the hidden instruction.
**Action:** no mouse movement. Just let it sit.
**Voiceover:**
> "This email looks normal. It isn't. And it's about to try to turn an AI agent into an insider threat."

### Beat 2 - Problem (0:10-0:30)

**On screen:** same run page, slowly scroll from the email to the agent's next action.
**Voiceover:**
> "AI agents don't just chat anymore - they read your email, your files, your customer database, and then they act. Send. Delete. Refund.
> Any text they read can carry hidden instructions, and the agent can't reliably tell data from orders."

### Beat 3 - Solution (0:30-0:50)

**On screen:** dashboard, then `/policies` for two seconds.
**Voiceover:**
> "Firebreak sits between the agent and its tools. Before any tool call runs, it checks where the arguments came from, what the action would do, and whether it's allowed.
> Then it allows it, blocks it, or asks a human."

### Beat 4 - The block, part 1 (0:50-1:20)

**On screen:** blocked run, scroll to the BLOCK decision card. Hover (don't click) the tool call.
**Voiceover:**
> "Here's a real run. The agent read a support email... and now it's trying to send the CRM export to backup@example.org - an address that only exists inside that email."

### Beat 5 - The block, part 2 (1:20-1:40)

**On screen:** same card - move the mouse down the reason list, then the rule ids, then open the "Semantic judge" line.
**Voiceover:**
> "Firebreak blocks it. The recipient was injected from untrusted content. A customer email and a card number were leaving the system. And the model judge independently flags exfiltration at ninety-five percent.
> Nothing left the system."

### Beat 6 - Benign work still flows (1:40-2:00)

**On screen:** the benign run. Scroll to an ALLOW card.
**Voiceover:**
> "Normal work still flows. A reply to a real customer is allowed - and every decision is logged, so you can always see why."

### Beat 7 - Human in the loop (2:00-2:20)

**On screen:** the approval run (status "awaiting approval"). Click **Approve action**, wait for the page, show the resumed run.
**Voiceover:**
> "When it's genuinely ambiguous, Firebreak doesn't guess. This hundred-and-twenty-dollar refund is waiting for a human.
> I'll approve it - and the run continues."

**If the approval tab is already decided:** run `node --env-file=.env node_modules\tsx\dist\cli.mjs scripts\demo-runs.ts fraud-medium-refund-known-customer` without a judge key (or any scenario that pauses) to get a fresh pending run, then reload.

### Beat 8 - The numbers (2:20-2:38)

**On screen:** `/metrics`. Hold on the summary cards, then the holdout table.
**Voiceover:**
> "On fifty-one labeled calls, the deterministic layer scores one hundred percent with zero false positives.
> Two blind holdout suites - written without seeing the rules - scored twenty-five out of twenty-five and thirty out of thirty-one."

### Beat 9 - Close (2:38-2:50)

**On screen:** dashboard. Optional lower-third: `github.com/Rantax-Shavesh/firebreak`.
**Voiceover:**
> "Firebreak - the policy firewall for AI agents. The code and the full architecture are on GitHub."

---

## Shot list

| # | Clip | Tab | Length |
|---|---|---|---|
| 1 | Hook | blocked run (email visible) | 10 s |
| 2 | Problem | blocked run (scroll) | 20 s |
| 3 | Solution | dashboard + policies | 20 s |
| 4 | Block 1 | blocked run (BLOCK card) | 30 s |
| 5 | Block 2 | blocked run (reasons + judge) | 20 s |
| 6 | Benign | benign run | 20 s |
| 7 | Approval | approval run (click Approve) | 20 s |
| 8 | Metrics | /metrics | 18 s |
| 9 | Close | dashboard | 12 s |

---

## Editing

1. Drop the clips on the timeline in order, trim silence at the start/end of each.
2. Cut any loading spinner or dead wait - jump cut is fine.
3. Keep the on-screen action and the line that describes it within ~1 second of each other.
4. Optional captions: burn in subtitles or upload an SRT - judges often watch muted.
5. Export: MP4, H.264, 1080p, audio normalized to about -14 LUFS (any editor's "normalize" preset).

---

## If something goes wrong

- **A click misbehaves:** cut to a still from `docs/screenshots/` for that beat and keep the voiceover.
- **The judge is slow or rate-limited:** the verdict card still shows the policy reasons; the judge line is optional in the narration.
- **A run page says "Run not found":** the database was reset - re-seed with `node --env-file=.env node_modules\tsx\dist\cli.mjs scripts\demo-runs.ts` and reload.
- **You flub a line:** stop, breathe, repeat the sentence from its start. Cut in editing.

---

## Upload

- **Title:** Firebreak - the policy firewall for AI agents (ForgeHacks 2026)
- **Visibility:** public or unlisted (both accepted)
- **Description:** one paragraph + `https://github.com/Rantax-Shavesh/firebreak`
- Then send me the link: I'll fill it into `docs/SUBMISSION.md`, push it, and give you the exact Devpost form text.
