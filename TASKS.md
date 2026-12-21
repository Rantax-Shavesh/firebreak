# Firebreak - improvement backlog

## Open
- [ ] Accessibility pass on the dashboard (focus styles, labels, contrast, semantics)

## Done
- [x] Mutation/stress suite: 420 cases / 902 calls, 0 verdict failures, 0 rule losses
- [x] Closed the stress rule losses: every attack call is still caught by the same rule as its pristine twin
- [x] README stress numbers updated to the final run (0 rule losses)
- [x] Fresh-context audit after the stress results: non-scalar args (arrays, nested objects) could bypass taint; `findTaintedArgs` now inspects their JSON form and the agent loop rejects non-scalar args
- [x] Homoglyph folding (case-insensitive, mixed-script runs only) plus the mixed-script rule
- [x] Encoding evasions: HTML entities in tokens, line-wrapped tokens, wrapped base64 bodies
- [x] Re-check holdout evidence after the rule change (holdout #1 100%, holdout #2 30/31 documented)
- [x] Independent holdout #1 and #2 (found 2 real bugs)
- [x] Live-agent containment eval
- [x] Approval resume after human decision
- [x] Policies page, in-app holdout metrics
- [x] CI on GitHub (green), MIT license, repo topics
- [x] LLM adapter tests
