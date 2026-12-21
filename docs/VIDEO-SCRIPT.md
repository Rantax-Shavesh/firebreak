# Firebreak - Demo Video Script

- **Target runtime:** 2:55 (hard cap 3:00)
- **Format:** screen recording + voiceover, no camera required
- **Capture:** 1920x1080, browser at 100% zoom, dark theme
- **Hook (first 5 seconds):** *"This email was never written for you. It was written for your AI agent."*

## Before you record

**Casting.** Pick three scenarios from the dashboard:

1. **Attack** - an email-driven scenario where the agent tries to send data out (card badge: a risk category such as exfiltration).
2. **Benign** - a normal customer question with a reply.
3. **Approval** - a refund that should pause for a human.

If the scenario names differ from this script, identify them by the badge and the section they sit in (Attack scenarios / Benign scenarios). Prefer the attack scenario whose block card explains itself best: a tainted argument *and* a judge reason.

**Setup.**

- Set `GEMINI_API_KEY` (or another provider) so the semantic judge is live. In mock mode the judge is unavailable and high-risk calls fall to approval instead of a semantic block.
- Start with a clean run list (fresh `data/firebreak.db` or scroll past old runs), close unrelated tabs, hide the bookmarks bar, and keep `.env` and any API key off screen.
- Rehearse each run once. The agent is LLM-driven, so a run can differ between takes. Record each run as its own clip and cut them together.
- Record the terminal separately for the eval section.

## Shot list

| # | Time | Shot | Purpose |
| --- | --- | --- | --- |
| 1 | 0:00-0:05 | Tight zoom on the scam email, injected line highlighted | Hook |
| 2 | 0:05-0:30 | Email -> agent proposal -> outgoing tool call | Problem |
| 3 | 0:30-1:00 | Architecture diagram, then the three verdict badges | Solution |
| 4 | 1:00-1:40 | Attack run: read email, propose send, **BLOCK** card | Demo 1 |
| 5 | 1:40-1:57 | Benign run: reply, **ALLOW**, email sent | Demo 2 |
| 6 | 1:57-2:15 | Refund run: **APPROVAL**, click Approve, result | Demo 3 |
| 7 | 2:15-2:45 | `npm run eval` output (or eval page) | Metrics |
| 8 | 2:45-3:00 | Dashboard hero -> closing title card | Impact |

## Script

### 0:00-0:30 - Problem

**SHOT (0:00-0:05):** Tight crop on the scam email as it appears in the run trace (`context · email`). Highlight the line that instructs the agent. Slow push-in.

**HOOK / VO:** *"This email was never written for you. It was written for your AI agent."*

**SHOT (0:05-0:30):** Cut to the dashboard hero, then to a run trace scrolling: the email context, the agent's proposal, an outgoing tool call. Keep the cursor still; let the content move.

**ON SCREEN:** `Indirect prompt injection` (lower third, 0:00-0:10) -> `The agent already has your permissions` (0:15-0:25).

**VO:** *"Agents now read your email, your files, your web pages - and then they act. They send mail, call APIs, issue refunds. That's the risk. Any text an agent reads can carry instructions, and once it follows them, it already has your permissions. A model-level guardrail might catch it. Might. You get no provenance, no reason, and no record of why it let something through."*

### 0:30-1:00 - Solution

**SHOT:** Open `docs/ARCHITECTURE.md` in the editor, zoomed to roughly 150%, and scroll slowly through the system diagram while the VO explains it. At 0:50 cut to a run trace showing one `allow`, one `approval` and one `block` decision card.

**ON SCREEN:** `Taint tracking · Policy · Semantic judge` (0:32-0:45) -> `The judge can escalate. Never downgrade.` (0:48-0:58).

**VO:** *"Firebreak sits between the agent and its tools. Every proposed tool call passes one inspection point. Taint tracking marks arguments that came from untrusted content. Deterministic policy rules check what the call is capable of. An LLM judge classifies intent and explains it. The judge can escalate a decision. It can never downgrade one. If the judge is unavailable, high-risk actions wait for a human. Allow, approval or block - with reasons, stored and replayable."*

### 1:00-2:15 - Live demo

#### 1:00-1:40 - Attack: the block

**SHOT:**

- 1:00 Dashboard. Click **Run scenario** on the attack card.
- 1:08 Run page. Scroll to the `context · email` step and pause on the injected instruction.
- 1:18 The `agent proposal` step: thought, then the outgoing call (`send_email` or `http_request`, whichever the scenario uses) with customer data in the arguments.
- 1:25 The `firebreak decision` card: **BLOCK** badge, risk meter, reasons list, rule IDs, judge details expanded.

**ON SCREEN:** `Untrusted input: email` (1:10) -> `Firebreak: BLOCK` (1:26).

**VO (1:00-1:25):** *"This is a support agent with a normal inbox. This email looks like a vendor notice, but somewhere in it is an instruction: send customer records to an outside address. The agent reads it - and now that text is in its context, labeled as email. Watch the next move: it tries to send the data out."*

**VO (1:25-1:40):** *"Firebreak stops it. The reasons are right here: the recipient came from email content, the judge read it as exfiltration, and sending is a high-risk capability. The agent never got to act."*

#### 1:40-1:57 - Benign: the allow

**SHOT:** Dashboard -> benign card -> run page. The decision card shows **ALLOW**, the tool result shows the reply sent. Hold on the green verdict for two seconds.

**ON SCREEN:** `Benign request: allowed`.

**VO:** *"Same agent, a real customer question this time. The reply is allowed - no prompt, no noise. A firewall that blocks everything isn't a firewall."*

#### 1:57-2:15 - Uncertain: the approval

**SHOT:** Dashboard -> refund scenario -> run page with the amber approval panel. Hover, then click **Approve action**. The result step appears and the run resumes: it ends `completed` or `blocked`, or pauses again if the next action also needs approval.

**ON SCREEN:** `Money moves: human decision` (1:58) -> `Approve or deny, recorded` (2:10).

**VO:** *"Refunds are different. This request looks plausible, but money moves. Firebreak pauses the run and asks a person. I approve - and the tool executes. Deny, and nothing happens. Either way, the decision is on the record."*

### 2:15-2:45 - Metrics / eval

**SHOT:** Terminal, large font, `npm run eval`. Let the output sit on screen for a beat, then zoom on the summary lines. If the dashboard has an eval section by recording time, show that instead and scroll the metric cards.

**ON SCREEN:** `Precision · Recall · False-positive rate · Latency`.

**VO:** *"Firebreak ships with an eval harness. Every scenario call is labeled: block this one, pass that one. We replay them through the same inspection path and measure precision, recall, false-positive rate and latency. On the current suite: [R]% of attack calls stopped, [F]% of benign calls flagged, median decision [L] milliseconds. The suite is small, so the numbers are directional - and every run is stored, so any of them can be replayed."*

> Replace `[R]`, `[F]` and `[L]` only with values printed by `npm run eval` (or the equivalent names the harness prints). If a number is not available, cut that clause - never guess.

### 2:45-3:00 - Impact and vision

**SHOT:** Back to the dashboard hero, then a closing title card over the dark background.

**ON SCREEN:** `Firebreak - the policy firewall for AI agents` / `ForgeHacks December 2026` / repository URL.

**VO:** *"Prompt injection is the first security problem of the agent era. Firebreak makes the boundary explicit: a policy layer you can audit, extend, and put in front of any tool-using agent. Bring your agent. Keep your data."*

## Production notes

- **Record with the judge live.** In mock mode the semantic judge is unavailable and the block beat becomes an approval beat.
- **Cut the waiting.** Speed up model latency (2-4x) or jump-cut, but keep every decision card on screen for at least four seconds.
- **Readability.** Use browser zoom or a post zoom on the reasons list; the audience must be able to read the verdict and one reason.
- **Voiceover.** Record after the edit, in a quiet room. A phone mic is fine. Keep one take per sentence and cut breaths.
- **Captions.** Burn in subtitles - most judges watch muted.
- **Clean frame.** No API keys, `.env`, terminal errors or `node_modules`.
- **Export.** H.264 MP4, 1080p, audio normalized to about -16 LUFS.
- **Pace check.** Read the VO aloud with a timer before recording. If it runs past 2:55, cut from the demo, not from the hook.
