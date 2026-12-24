# T-041 S6c1: saying yes (the accept)

Yaarian is a friends-first calling app. On the server one person can ask another for a practice call (S6a), and requests end by "not now", cancel, running out, a block or a closed account (S6b); all of it is switched off. This slice adds the yes: a request becomes exactly one call. It is the most delicate slice of the whole feature.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/t041-s6-design.md` (revision 5 with [R5b]): sections 2, 3 ("A late yes", "The token right after `accepted`"), 5 (row `accept`, "Repeated accept"), **9 whole**, 12 tests 9, 10, 10c, 11, 13 rows S6c1 and S6c2; the designer's `s6-design-rev5/trial/requests.ts` and `races.ts` (not code to copy blindly); `t041-s3-calls.md`, `t041-s5-design.md`; `data/reviews/t041-s6b1-opus-r1.json` with `s6b1-opus-r1/`; D-302, D-407, D-430, D-444, D-464, D-467, D-471, D-472 in `ship/decisions.md`; the contract `packages/shared/src/talk.ts` (`PracticeAcceptFacts`, `TalkCallView`, the comment at `callEligibility` about reading once more behind the INSERT).

**Branches:** two, one after the other (points 1 and 2), from the head that I name in my message. `npm run build:shared` first.

1. **First a small slice of its own, S6c0** (branch `agent/T-041-s6c0-open-points` from the named head, own push, own text `data/pr-t041-s6c0-body.md`, about 210 lines, past 260 tell me): the open points of the last two reviews (`data/reviews/t041-s6b1-opus-r1.json`, `data/reviews/t041-s6b2-opus-r1.json`, scripts in `s6b1-opus-r1/` and `s6b2-opus-r1/`):
   - 2021 to 2026: the missing tests (friend calls and the person called in the sweep; the length in the twin; a suspended account or a sign-in that ran out while an action waits; an action without the pair keys; events before the commit, the right pool; the timer tests on a slow computer).
   - 2027 and 2041 together: one row that the contract refuses must stop neither the sweep for the others nor a block or a closing. The end is stored, the event of that one row is left out, a fixed word is logged (no id, no content).
   - 2042: the length (expiresAt minus createdAt) stays in the twin; one helper for the three test files.
   - 2043: a block and a closing that tell before the commit; `closed_at`; the others only if cheap, else say so.
   - 2044: no change of behaviour; one sentence in the backend README. In S6c1 measure how long the accept can hold the request row at most, and write the number in the text: I decide after that.
   - 2045: the test key belongs to the suite's own schema.
   Then S6c1 on a new branch `agent/T-041-s6c1-accept` from the head of S6c0. One reviewer looks at both.
2. **`accept`** in `POST /v1/talk-requests/:id/actions`: steps 1 to 7 of section 9, exactly in that order; steps 4 to 6 in the new `calls/practice-start.ts`; its place in the lock scan (S0-12a allows exactly this second place where a call becomes `accepted`). The facts at the accept stage come from ONE statement, built from the pieces of `talk/facts.ts`; the table of facts there is not written twice.
3. **Replies:** 200 `TalkCallView`; every refusal with its word as in section 5; one word (`not_available`) for everything about the other person; a request whose time is over is stored `expired`, committed, and answers `conflict`, whatever else is true. **The repeated accept:** the same call while it runs, also after a 503 for the room (then `prepareRoom` again); afterwards or from another session `conflict`.
4. **After the commit:** `talk.request.updated` to both, then the room as for a friend call (`call.accepted` to both, or 503 and the reconcile loop goes on), then one sweep for these two people.
5. **Tests** with real server code, orders forced with locks and seen in `pg_locks`: 9, 10, 10c, 11, each with its named mutant; plus: a yes makes exactly one call with the right people, times, `planned_end_at` and accepting session; the twin for the asker: every refusal of a yes looks to the asker like no answer. **Not in this slice:** the accept beside blocks, closings, sign-outs, creates and a friend's ring in every order (tests 7, 8, 10b, 13: S6c2, directly after it). Say so in the text.

S6c1 about 350 lines; past 430 tell me at that moment; if it would go past 480, stop and show me where you would cut. CRITICAL (`talk/**`, `calls/**`). No change in `packages/shared`.

**For every promise one deliberate fault that turns a test red** (list them in the text): the reviews of the last slices found right code, but promises that no test held.
**If the design and the code contradict each other, stop and show me both.** Checks, commands, scratch (`data/<name>` at the ROOT of your folder), the user's phone test, text (`data/pr-t041-s6c1-body.md`) and finish as in `s6a2-brief.md`; all lock scans before every push; `npm run test:e2e` once; one full backend suite at the end, with a look before AND in the middle whether another suite runs.
