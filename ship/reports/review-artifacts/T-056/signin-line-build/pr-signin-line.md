fix(yaarian): one waiting line in front of the sign-in, keys seen before go first (T-056, D-614, D-616)

Branch `agent/T-056-signin-line`, head `57fa6b923310`, on `agent/T-056-signin-end`.

## Summary
During a flood of sign-ins with unknown keys, people the server has already seen sign in should stay served.
- One line in front of the sign-in pool: keys this process has seen sign in first, all others after them. At most one lookup fewer than the pool holds, so the revocation listener keeps its connection.
- One key holds at most 8 places in front and 8 at the back: 18 at once for a known key (2 running), 10 for an unknown one. 200 places at the back, 400 in front, one second at most; beyond that 503 with the log word of a full pool.
- A refused key loses its priority at once. Hashes are held in memory only, at most 10,000, and never logged. The order decides who goes first; every request still asks the database.

**Before the outside test:** `agent/T-056-names-few` must land too. The app's Requests tab reads one name per person all at once, which these limits would refuse in part.

`barred-routes.test.ts` now asks its routes one after another (same claim). No package, migration, contract or app change.

## Test plan
- [x] The new tests are red against a pass-through line
- [x] Eight faults each turn a named test red
- [x] typecheck, lint, named test groups (395 tests)
- [ ] Two fresh reviews (critical path `auth/**`) and the orchestrator's full run
- [ ] Flood cells with and without the line

🤖 Generated with [Claude Code](https://claude.com/claude-code)
