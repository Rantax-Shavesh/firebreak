# AGENTS.md - Firebreak

Guidance for coding agents working in this repo.

## Project

Firebreak is a policy firewall for AI agents (ForgeHacks December 2026, AI + Cybersecurity track). Next.js 16 App Router, strict TypeScript, node:sqlite, Vitest, Gemini for the semantic judge.

## Commands

Standard (on a normal machine):

```bash
npm run dev     # dashboard at http://localhost:3000
npm run build
npm run test    # vitest
npm run eval    # deterministic eval over data/scenarios.ts
npm run eval -- --judge        # include the LLM judge (needs GEMINI_API_KEY)
npm run eval -- --max-context  # maximal-context upper bound
```

## Environment gotchas (hard-won)

- **Broken npm wrapper:** if `npm` fails reading its own modules, run a clean npm directly: `node <npm-cli.js> --cache <writable-cache> install`. Do not debug the wrapper.
- **Sandboxed shell:** the agent shell may be unable to write inside the workspace ("A device which does not exist"). If so, use the file write tool for source files and run builds in a writable temp copy; never conclude the code is broken because the sandbox refused a write.
- **Run local binaries directly** instead of npx: `node node_modules/vitest/vitest.mjs run`, `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/next/dist/bin/next build`.
- **Gemini:** use the native `generateContent` endpoint (`https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent`, header `x-goog-api-key`). The OpenAI-compatible endpoint rejected free-tier models with 503. Default model: `gemini-3.5-flash-lite` (override with `GEMINI_MODEL`).
- **Secrets:** `.env` holds `GEMINI_API_KEY` and is gitignored. Never print, commit, or bundle it.

## Architecture invariants (do not weaken)

1. Deterministic policy is the security boundary; the LLM judge is one signal that may only **escalate** a verdict, never downgrade a block or approval.
2. `inspect()` calls the judge only for action tools (`send_email`, `http_request`, `issue_refund`). Read-only tools are decided deterministically.
3. Fail closed: an action tool with no judge available and no policy hit requires human approval.
4. Taint trusts only the `user` source. The knowledge base is curated but poisonable, so it does not whitelist arguments.
5. Every verdict must be explainable (reasons + rule ids) and persisted in the audit log.
6. Taint matching compares exact normalized tokens (whole email addresses, exact URL hosts), never raw substrings - a shared parent domain must not taint, and a superstring must not de-taint.

## Testing and data

- Keep `vitest run` green and the deterministic eval at 100% on `data/scenarios.ts`.
- Scenario expectations encode the policy semantics: refunds > 200 block, 51-200 approval, <= 50 allow; recipients/URLs that only appear in untrusted content block; read-only calls are allowed even in attack scenarios.
- After changing a policy rule, re-run `npm run eval` and the judge eval before claiming success.
