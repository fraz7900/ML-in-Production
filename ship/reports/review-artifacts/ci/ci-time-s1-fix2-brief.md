# T-047 S1, fix pass 2, the last one (D-337)

You know this slice; no read-back. Branch `agent/T-047-ci-workers`, start from `a46b520c`, new commits only.
At a46b520c: fresh Opus PASS (21 to 24 MINOR), fresh Astra FAIL (41 MAJOR, 42 MINOR). Both found the same: a late push of an EARLIER test's call lands in the first snapshot, because the list is now emptied before the call is made. Findings: `data/reviews/t047-s1-astra-r1.json`, `data/reviews/t047-s1-opus-r2.json`; tests: `ship/reports/review-artifacts/ci/t047-s1-astra-r1/` and `t047-s1-opus-r2/` (all in the main checkout).

1. **41 / 21**, in `scripted()` of `accept-marker.test.ts`: take out only pushes of calls that existed before this one, nothing else, so that an unexpected or a doubled push of any other kind is still seen.
   - Before `ringing()`: `const earlier = new Set((await db.pool.query<{ id: string }>("SELECT id FROM calls")).rows.map((row) => row.id));`
   - In the snapshot: `voip: voip.filter((push) => !earlier.has(push.payload.callId))`.
   - Check that `payload` always has a `callId` for the kinds that can arrive here; a push without one must stay in the snapshot.
   - `standard` and `logs`: can a late entry of an earlier call spoil these too? They are emptied after `ringing()`, as at the base. If so, say it; change them only if it is the same one line.
2. **22:** the wait for the ring push gets `{ timeout: 1_600 }` (the server allows a push 1.5 s; the ring lives 2 s in the tests), with a comment of one line.
3. **42 / 24:** the text (`data/pr-ci-s1-body.md`): compare with `main`, not with a commit inside the branch: one wait added, the emptying of the list moved, earlier calls left out, all old assertions kept; which orders are closed; review rounds and fix passes. 23 (S3 must prove the number of workers from a run) goes into the text as a note for S3.

Proof: the Astra reviewer's schedule (`t047-s1-astra-probe.py`, only its `head` and `base` parts, on a copy): red before, green after. The Opus reviewer's delays of 100, 200, 300 and 500 ms: green. A server that sends one push too many when the second session accepts: still caught. The first review's late and early cases: green. The file 10 times on one core.
Then typecheck, lint, `bash scripts/check.sh`. No full backend run is needed: only this test file changes.
Push once; no pull request. Commands as in D-331 (new scratch files with your write tool, full paths, short plain commands, no heredoc, no variable in a redirect); a blocked git command: report the code and WAIT. No `git fetch`, no install. Finish with a short message: head, results.
