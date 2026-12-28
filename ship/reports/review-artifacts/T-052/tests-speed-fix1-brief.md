# Fix pass 1: tests that go red only because the machine is slow

Round 1 (Opus) at `6526c6aa72fd03f8497a26fc556c8168f584a650`: **FAIL**, T-052.130. Evidence and the planted faults: `ship/reports/review-artifacts/T-052/tests-speed-r1-opus/`
(`result.json`, `plant.mjs`, `faults.sh`; read only). Two of the eight tests try again and throw tries away without looking at what the try showed. The rule stands: **no assertion is
dropped or made weaker, and that holds for every try, also one that is thrown away.**

Branch `agent/T-052-tests-speed`, on top of the head. Tests and helpers only. At most about 120 further changed lines.

1. **F-T-052-1760 (MAJOR), `staff/command.test.ts`, both loops.** In every try that did not reach the COMMIT: the answer is `busy` or `unsure`, never `done`; and nothing was stored for
   that person (look at the row: this is stronger than the review asks, and cheap). Correct the comment: which answers such a try gives.
   Red for: `oddDone`, and `lateDone` with a slow first decision.
2. **F-T-052-1761 (MAJOR), `calls-keyed-lockcall.test.ts`.** A try may be thrown away only when the machine is shown to have been slow in that same try: an idle twin of V's request,
   measured in the same try, was slow as well. Before a try is thrown away, V's reply is compared with the twin. If V was slow and the twin was not: red. Say in the comment what "slow" is and
   why that number (the program's 1 s for F's revoke is the measure).
   Red for: `waitFirst`; still red for the wait in every try, the lock on F's row and the lock on the mint's call; still green with the mint 1.5 s slow and with one read 1.2 s slow.
3. **F-T-052-1765, `staff/codes.test.ts`.** The server frees a forgotten transaction after 30 s, so with 45 s the test is green for a transaction that is never ended. Set the limit of the clearing to 25 s,
   under those 30, and correct the comment. Red for: a transaction never ended.
4. **F-T-052-1762 and 1766, `build.test.ts`.** Ask `admin` only if it was connected. The clean-up gets 5 minutes in the server and 6 in the hook, not 14 and 15: 620 s was measured only on the slow
   local server, which the tests no longer use, and GitHub's whole job has 30 minutes. Say so in the comment.
5. **F-T-052-1763, `staff/rest.test.ts`.** Count every look that names one of the three tables, also one that begins with a comment. That a slow look with few rows passes up to the program's own 2 s is accepted.
6. **F-T-052-1764, `admission.test.ts`.** Accepted as it is, no change: how fast a slot comes back is not what that test is for.

**Proof:** a table with each fault above against 6526c6aa and the new head; the four changed files twenty times green; `src/staff`, `src/admission*`, `src/calls-keyed-lockcall*`, `src/build.test.ts` once; typecheck; lint.
Work rules as in `tests-speed-brief.md`, with two changes: scratch is `data/t052-sp2/` at the TOP of your worktree (the clean-up tool may only delete there), and one test run at a time; two others
share the machine.

**Finish with** the full head, the table, the changed lines, what you did not verify. No read-back: start, unless something is unclear.
