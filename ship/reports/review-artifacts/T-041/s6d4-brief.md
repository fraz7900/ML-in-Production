# T-041 S6d4: fix pass 1 for S6d2, and the last small points of the server part

The review of the last four server slices: S6d1, S6e2, S6d3 PASS; S6d2 FAIL because of one missing sentence in the README (F-T-041-2439). Findings: `data/reviews/t041-s6d1-opus-r1.json`, `-s6d2-`, `-s6e2-`, `-s6d3-` in the main checkout; the reproduction `ship/reports/review-artifacts/T-041/s6-end-opus-r1/end.probe.test.ts`.

Your S6d3 is pushed (`d4d34c3b`, by the orchestrator, while your account was at its limit); the full suite there: 2537 passed, 10 skipped, 181 files; `test:e2e` exit 0.

Branch `agent/T-041-s6d4-readme-and-points` from `d4d34c3b`, about 120 lines, past 200 tell me.

1. **2439 (MAJOR), first:** the reproduction as a failing test if it makes sense as a lasting one (a README sentence held by a test: only if the reviewer's probe is short; else say why not). The README's "all of this must hold" gets the two missing conditions: the legal and age work, and **the user's own separate yes, last** (section 11 rows 20 and 21, D-276). Compare the list once more with section 11, row by row: every open row by title. Also D-481's condition: measure the connections again before a second server or clearly more than 50 people at once.
2. **2440:** barring a person works also when an old, expired bar is stored; try the SQL of the README once against a test schema, all of it, on and off.
3. **2446:** the rollback recipe has the check "0 running practice calls".
4. **2453:** a half is run again only when `pg_locks` shows that somebody else held the key; otherwise a 503 is red.
5. **2454:** the comment at the limit says the truth (a yes that arrives while the first is being stored can take about twice as long), or the limit covers both waits if that is one line; say which.
6. **2431:** the rows of open requests say which answer they expect and why.
7. **2455:** the results in `data/pr-t041-s6d3-body.md`.

Checks: the touched files, `talk/**`, lock scans, typecheck, lint, `check.sh`. No full suite if only tests, README and a comment changed; one if `accept.ts` changes its behaviour. Commands as before (no heredoc, no `sed`, no variable in a redirect). Text `data/pr-t041-s6d4-body.md`. Then a fresh reviewer looks at the fixes only.
