fix(yaarian): an upgrade whose phone leaves in the ordinary way gives up its sign-in (T-056)

Branch `agent/T-056-signin-end`, head `4a46a2707b79`, on `75a45038d19d`.

## Summary
- While an upgrade to `/v1/events` waited for its sign-in, the server noticed only a reset. It now closes the socket when the phone ends it before the answer (F-T-056-690). A socket that is open already behaves as before.
- Tests for four faults the last slice's tests let pass (F-T-056-691) and for a phone that leaves as the connection comes free under a deadline (701). A failing test no longer leaves its server and pool open (700).

Three lines of product code. No package, migration, contract or app change. Merge after the slice of D-610 (`agent/T-056-signin-gone`).

## Test plan
- [x] The test for 690 is red without the rule
- [x] Each fault of 691 and 701 turns a named test red
- [x] typecheck, lint, named test groups (378 tests)
- [ ] Two fresh reviews (critical path `auth/**`) and the orchestrator's full run

🤖 Generated with [Claude Code](https://claude.com/claude-code)
