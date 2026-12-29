# S7 repair 3 (question 91, D-618): finding, repair, fault, message

"Old" = the same fault on the five S7 test files and the journal at S7e `87863a844` (`S7_OLD=1`), "new" = the repaired
heads. Faults are in `faults.config.mjs` (planted while loading; nothing under `src/` changed). Logs beside this file.

| Finding | Repair | Fault | Old | New | Message on new |
| --- | --- | --- | --- | --- | --- |
| F-T-052-2190 (S7a) | a server error on a statement sent while the connection was idle is "cannot follow" | doError:cases (DO that commits twice, then raises) | green | red (5 stories) | "the watcher cannot follow: an error outside a transaction, which can hide a commit" |
| F-T-052-2191 (S7b) | triggers ENABLE ALWAYS; only a transaction that sets `s7.moving` (db.move) is exempt | replica:model (go-on) | green | red | "more than the line changed, or the line went back" |
| 2191 | same | replicaProbe:model (during a probe) | green | red | "something new between two after their end: PUT /v1/friendships/.../call-consent" |
| F-T-052-2165 (S7b) | the database compares the line (`onward`), in microseconds | micro800:model, micro1:model | green | red | "more than the line changed, or the line went back" |
| F-T-052-2194 (S7e) | the story asserts a declined request before the deletion | noRequest:cases | green | red | "a request made and declined: expected undefined to be 'declined'" |
| 2194 | same | noDecline:cases | red (by `used`) | red | "a request made and declined: expected 'pending' to be 'declined'" |

Healthy runs show no error the new rule would stop on: probe `idle` wrote no `IDLE` line in the three files (14/14) and
in the model file with seeds 18004 and 777.

## Other "not earlier than" comparisons through Date
- `test-s7-model.ts:162` (rule "line"): strict `>` between two `Date.parse` values. Right: `Date.parse` cuts to
  milliseconds, so a step back inside one millisecond gives equal values and `>` is false, so it fails. A step forward
  inside one millisecond would fail too (loud, not silent). By reading; no separate fault for this line.
- `s7-model.test.ts:156-159`: not an ordering. Equality of the line through `getTime()` (milliseconds). A move smaller
  than that without go-on passes this line; the round's own comparison of the full row text is what covers it.
- `s7-worlds.test.ts:56`: formats times as whole hours for the comparison of two worlds (2143, left).
- `test-s7-world.ts` onlyTheLine: repaired.

## All faults of repair pass 2, again, at the top
- Red as before: end, batch, delay, overlap, goBack, report, chain, undone, bio, bioTail, savedBar, profileEarly,
  profileLate, laterClosed, latestEnd, usedClosedDeclined, v2confirm, v3confirm (`all-1.log` to `all-3.log`).
- Green as before, correct jobs: alias, rolledBack.
- Watcher, journal and clean-up trials pass. One intended change: "server error, idle" now stops ("cannot follow").
- One hour early: 5 failed, 8 passed. One hour late: 1 failed, 12 passed. Both as before.

## Checks
- typecheck 0 at all five heads.
- `npm run lint` at the top: 1, all 38 errors in the untracked `projects/yaarian/data/t041-s7-p3-opus-r2/` (not mine,
  not touched). `eslint . --ignore-pattern "data/**"`: 0.
- Three files 14/14 in 112 s; seed 18004 3/3 in 65 s; seed 777 3/3 in 65 s.

## A command of mine that was refused
`cd <worktree> && cat > data/t052-s7-fix3-a.py 2>/dev/null; rm -f /dev/null 2>/dev/null; true`: a placeholder with no
purpose, against "no rm". Refused as a whole, nothing ran, not retried. No dcg code was given.
