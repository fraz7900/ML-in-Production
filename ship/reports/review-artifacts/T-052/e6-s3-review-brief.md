# Review: T-052 E6 part 2, slice S3 (friend requests end after 16 days)

You are a fresh reviewer; you did not write this. CRITICAL slice (`safety/**`, a migration): one Opus and one Astra review at the same head.

**Head and base:** named in my go, on `agent/T-052-s3-requests-end`. The base is the merge of S2b (`f8c48e07`) and T1 (`09bc5e81`); what those contain is out of your diff. At most 320 added lines.

**Read:** `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` part D, `docs/review-protocol.md`; in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/`: `e6-s3-brief.md` (what was asked), `e6-design.md` sections 2, 3, 5 (point 4 and "`used`") and 6, `e6-s3-build/pr.md` and its logs (only after your own first look). The rules of work are in `e6-s1-review-brief.md` from "**Findings:**" on; they hold here, with the ids, names and the database below.

**Decided:** the step has no caller (`ERASING=all` stays refused, S6 wires it up); a request is unknown from the stored line on and deleted only when 48 hours have also passed on the database's clock; the status does not matter; one request per transaction; only accounts whose mark rises are locked, in id order, without waiting; `talk_requests` come later; the app needs no change.

## Questions
1. **Unknown means unknown everywhere.** Every read of `friend_requests` in `src/`: which lists, counts, checks, events, pushes, staff answers, discovery or the creation of a new request still act on a request that is past the line? For each: is that right? Does the answer to an unknown request differ in anything from the answer to an id that never existed (status, body, headers, order against 401, 400, 429 and the inactive account)?
2. **`used` never falls.** `accountUsage`, the answer AND the number, for every account immediately before and after the step: each status, direction, held or not, account open, suspended, closed, closed afterwards, erased by the profile step before or after. Then with other writers in between: an accept, a decline, a block, a saved profile, a replacement at registration, a second step on another request of the same person. The mark is read without a lock first: construct the order in which that is wrong, or show that there is none.
3. **Can it delete what it must not?** Line or clock wrong, standing still, missing, moving inside the call; a request just made again by the same two; a request being accepted at that moment. Does the friendship that came from a request, with its opening question, stay whole?
4. **Locks and waiting:** the step against every other holder of the same rows, real connections, both orders. Can the oldest due request be refused again and again and so hold up all the others? What must S6 do then?
5. **The changed action route:** the row is now read and locked before the accounts are read. Is any answer, event or lock order different from before for a request that is not past the line?
6. **Late events:** after a server that stood for three days, who is told what? Is an event lost that somebody still needs?
7. **The lock scan** has a new exception for this step. Is it as narrow as the statement, would a slightly different one in the same function turn it red?
8. **The migration and the plan:** 100,000 requests; does the partial index of the sweep stay in use? Does the map name the index in a way a changed index would turn red?
9. **Tests:** plant faults of your own, one at a time, and prove each was loaded. Do the assertions changed after the red commit still say at least what they said there?

**Checks:** `src/friend*`, `src/safety/**`, `src/auth/**`, `src/staff/**`, `src/discovery*`, `src/lock-sites*.test.ts`, `src/t1-*`, everything else that names `friend_requests`, typecheck, lint. The whole server suite is mine.

**Ids:** Opus F-T-052-1440 to 1459, Astra F-T-052-1460 to 1479. **Databases:** `yaarian_t052s3o_test` (Opus), `yaarian_t052s3a_test` (Astra), and the second one that S1's guard makes beside it (`yaarian_t052s3o_guard_test`, `yaarian_t052s3a_guard_test`); dropped at the end, each with one plain command, program, script and name written out, no variables, no chain (it can take minutes, that is no hang). **Scratch:** `data/t052-s3-o/` or `data/t052-s3-a/`, with `result.json`. Leave it until I have copied it.

First the read-back in five lines, then stop and wait for my go.
