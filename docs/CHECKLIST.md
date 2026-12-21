# Submission checklist - Firebreak @ ForgeHacks December 2026

Deadline: **Sunday Dec 27, 2026, 12:00 PM ET** (17:00 UTC / 22:30 IST). Submit early - an incomplete submission is not judged.

Repo: https://github.com/Rantax-Shavesh/firebreak (public, pushed)

## 1. Demo video (you're making it yourself)

- [ ] Follow `docs/VIDEO-SCRIPT.md` (shot list + voiceover) or your own plan
- [ ] Show: a scam/injection email, the agent trying to act on it, Firebreak blocking it, one benign action allowed, one approval flow, the metrics page
- [ ] Upload to YouTube or Vimeo
- [ ] Copy the video URL: ____________________

## 2. Code - DONE

- [x] Public repo: https://github.com/Rantax-Shavesh/firebreak
- [x] `.env` not committed (only `.env.example`)
- [x] MIT license, topics, CI workflow

## 3. Screenshots - DONE

- [x] `docs/screenshots/` - dashboard, metrics, blocked run, benign run, approval run, block card, injection email, approval box, allow card, policies page

## 4. Fill in the submission text

- [ ] Open `docs/SUBMISSION.md` and replace the video placeholder with the real link (send it to me and I'll do it)
- [ ] Optional final read for tone

## 5. Submit on Devpost

- [ ] Project title + short description
- [ ] Track: **AI + Cybersecurity**
- [ ] Video link
- [ ] GitHub repo link
- [ ] Written description (from `docs/SUBMISSION.md`)
- [ ] Screenshots / architecture diagram (`docs/ARCHITECTURE.md`)
- [ ] Submit, then re-open the submission and verify every field.

## Optional bonus-prize angle

- [ ] The Vixentio prize recognizes projects built with several AI coding agents working together - this project was built by a swarm of subagents. One honest sentence in the description is enough.

## Final safety checks

- [ ] `npm test` passes locally (115 tests)
- [ ] `npm run eval` shows 100% deterministic
- [ ] `npm run build` succeeds
- [ ] Submitted before Dec 27, 12:00 PM ET
