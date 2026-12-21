# Firebreak - improvement backlog

## Open
- [ ] Close the 9 stress rule-loss calls (a mutation defeats one rule but an unrelated rule still blocks)
- [ ] Update README stress numbers (still cites 15 rule-loss calls / 17 hits; the final run is 9/9)
- [ ] Accessibility pass on the dashboard (focus styles, labels, contrast, semantics)
- [ ] Fresh-context audit of the whole repo after the stress results

## Done
- [x] Mutation/stress suite: 420 cases / 902 calls, 0 verdict failures (rule-aware: 9 rule-loss calls tracked)
- [x] Homoglyph folding (case-insensitive, mixed-script runs only) plus the mixed-script rule
- [x] Encoding evasions: HTML entities in tokens, line-wrapped tokens, wrapped base64 bodies
- [x] Re-check holdout evidence after the rule change (holdout #1 100%, holdout #2 30/31 documented)
- [x] Independent holdout #1 and #2 (found 2 real bugs)
- [x] Live-agent containment eval
- [x] Approval resume after human decision
- [x] Policies page, in-app holdout metrics
- [x] CI on GitHub (green), MIT license, repo topics
- [x] LLM adapter tests
