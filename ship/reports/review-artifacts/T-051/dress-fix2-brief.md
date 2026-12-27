# A test that looks too early, and two README sentences (T-051, F-T-051-750, 731, 740). SMALL

New branch `agent/T-051-dress-fixes2` from `faa74ed440f68e16ea6e5947b8979b98abc948d1` (the head of pull request #218, which stays untouched). Same limits as `dress-fix-brief.md`; scratch `data/dress-fix2/`, own database `yaarian_dressfix2_test`. You know the subject: no read-back needed, start at once; ask when something here is wrong.

## 750: `src/upgrade.test.ts`

GitHub was red once: "gives a whole request a limit, and says so to the client (F-T-051-135)", `expected '' to be 'HTTP/1.1 408 Request Timeout'`. Not a fault of the server. `pause(300)` followed by `letGo(...)` takes for granted that the server has accepted the connection by then. Holding the process up for 400 ms during that pause gives exactly this red: `letGo` finds no connection YET and says "let go". Reproduction, in memory: `data/orch-f8/race408.mjs` in the main checkout, `CASE=stall`.

The same pattern stands in other cases of this file. There it does not turn red; it turns green without having looked, which is worse.

- Repair it once, in the helpers, so that `letGo` cannot answer before the server has seen the connection it is asked about (for example: count what the server's `connection` event has seen since `build()`, and wait, with a limit, for at least one). Where a case then reads the client's answer, it waits for the answer (`expect.poll`), not for a moment.
- Every expectation stays as strict as it is: the same status lines, the same limits, nothing removed. No product code.
- Prove it: (a) the hold-up during the pause, red before and green after, for the 408 case; (b) the same hold-up for one other case, showing that it looked before and after (before: green although the server never let go, by a planted fault; after: red with that fault); (c) two planted product faults in memory, `--no-fsModuleCache`, proven loaded: `requestTimeout` without effect, and a cut without an answer. Both red.

## 731 and 740: `services/backend/README.md`

- 731, the paragraph on switched-off calls: the 409 `not_accepted` is for a call that is still live; one that is cancelled or over answers 409 `conflict`, one that has rung out 409 `ring_expired`. Check the words in `calls/routes.ts`; Astra's evidence is in `dressfix-s/`.
- 740, step 1 of the order: PostgreSQL and Redis must be running; one command that makes a user with a password of its own and a new empty database (`createuser --pwprompt …`, `createdb --owner …`, or the SQL for it), with placeholders; the password of the local Compose file is for development only.

## Result

Run the whole of `src/upgrade.test.ts` three times, `settings-list.test.ts`, `auth/account-status.test.ts`, `src/lock-sites`, typecheck, lint; independent parts side by side, at most two workers. Two commits (tests, README) with your trailer, push the new branch, no pull request. Report the full head, the counts, the table of faults. `data/dress-fix2/pr-text.md` as before. Leave the scratch until I have copied it.
