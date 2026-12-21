# Submission checklist - Firebreak @ ForgeHacks December 2026

Deadline: **Sunday Dec 27, 2026, 12:00 PM ET** (17:00 UTC / 22:30 IST). Submit early - an incomplete submission is not judged.

## 1. Record the demo video (3 minutes max)

- [ ] Follow `docs/VIDEO-SCRIPT.md` (shot list + voiceover, 2:55 planned)
- [ ] Show: the scam email, the agent trying to act on it, Firebreak blocking it, one benign action allowed, one approval flow, the `/metrics` page
- [ ] Record the screen + voiceover (any screen recorder; 1080p minimum)
- [ ] Upload to YouTube or Vimeo (public or unlisted)
- [ ] Copy the video URL: ____________________

## 2. Publish the code

- [ ] Create a public GitHub repository
- [ ] Push: `git remote add origin <repo-url>` then `git push -u origin HEAD`
- [ ] Confirm `.env` is NOT in the repo (only `.env.example` should be there)
- [ ] Copy the repo URL: ____________________

## 3. Screenshots (recommended by Devpost)

- [ ] Dashboard (`/`)
- [ ] A blocked run trace (`/runs/<id>`)
- [ ] Metrics page (`/metrics`)
- [ ] Save them next to the submission (Devpost lets you upload images)

## 4. Fill in the submission text

- [ ] Open `docs/SUBMISSION.md`
- [ ] Replace the video and repo placeholders with the real links
- [ ] Optional final read for tone

## 5. Submit on Devpost

- [ ] Project title + short description
- [ ] Track: **AI + Cybersecurity**
- [ ] Video link
- [ ] GitHub repo link
- [ ] Written description (from `docs/SUBMISSION.md`)
- [ ] Screenshots / architecture diagram (`docs/ARCHITECTURE.md`)
- [ ] Click submit, then re-open the submission and verify every field.

## Optional bonus-prize angle

- [ ] The Vixentio prize recognizes projects built with several AI coding agents working together - this project was built by a swarm of subagents. If you mention it, keep it to one honest sentence in the description.

## Final safety checks

- [ ] `npm run test` passes locally (98 tests)
- [ ] `npm run eval` shows 100% deterministic
- [ ] `npm run build` succeeds
- [ ] Submitted before Dec 27, 12:00 PM ET
