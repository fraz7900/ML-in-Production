# T-048 S7, fix pass 1: a dying connection is never handed on, and one loss is one line

From `dbceb1b3`, in your folder, branch `agent/T-048-s7-lost-connection`, new commits only. The first review (Opus) passed the slice with small points, the second (Astra) did not: in the main checkout `/home/fraz79/projects/paseo-trial-repo`: `data/reviews/t048-s7-astra-r1.json` (301, 302 MAJOR; 303, 304), scripts and `evidence.md` in `ship/reports/review-artifacts/T-048/s7-astra-r1/`; `data/reviews/t048-s7-opus-r1.json` (281, 282), with `modes-head.txt`, `modes-fix.txt` and the proxy scripts in `s7-opus-r1/`. Both reviewers confirm that the server survives a whole restart.

1. **301 (MAJOR): a dying connection must not reach the next request.** PostgreSQL first answers the running COMMIT with an error (57P01), and only later the socket closes. In between, `transact` in `db.ts` releases the connection as healthy, and the pool hands it to somebody who is waiting: an uninvolved request fails too. Rule: **after a failed BEGIN, COMMIT or ROLLBACK, and after any error that means the connection is gone, the connection is released with an error, so that the pool throws it away.**
   - "Gone": SQLSTATE 57P01, 57P02, 57P03, class 08, or a driver error without a SQLSTATE. Name them in one place. An ordinary error of a statement (a constraint, a lock time-out, 57014) keeps the connection as today, if the ROLLBACK after it worked.
   - Nothing about the results changes: a lost COMMIT stays an error for its caller, and is never tried again. `expiry` works as today, and nothing is released twice.
   - Look for other places that release a connection by hand (`pool.connect()` in `src`, without tests) and list them; repair one only if it can hand on a dying connection.
2. **302 (MAJOR), 281: one loss is one line,** in every case that both reviewers found: between two statements (today two), during a pool query and others (today none). Remember the connection, not the error object, and also log when a query fails because the connection is gone. If there is a case in which one line cannot be reached simply, tell me before you write more code; then the README says what is true.
3. **303, 282:** the second test must be red without the repair: hold the connection until its error event, and let a second request wait for a connection before it is released. Take over `queued.mjs` and `production-pools.mjs` as tests.
4. **304:** connections that were opened before `buildApp` got the pool: say in one line of comment and in the text that the server opens its own fresh pools, or cover them on `acquire` if that is shorter.
5. README and text: only what the tests show. **No results of reviews in the text.**

**Limits:** about 120 lines with tests. `transact` carries every write of the server: change as little as possible there, and run every test file that uses `transact` with a fake or real connection (`budget`, `pair-lock*`, `calls*`, `consent*`, `join-*`, `delivery`, `lock-sites*`). No existing test changes; if one turns red, stop and tell me. Break each rule once on purpose and see its test turn red.

**Checks:** as in `s7-brief.md`; **at most 2 workers, and the full backend suite only after I say so** (two others are waiting for theirs). Commands as in D-331. Push once, when all is green; no pull request.

Finish with a short message: head, lines, the table of cases with the number of log lines before and after, which test was red with which breakage, results.
