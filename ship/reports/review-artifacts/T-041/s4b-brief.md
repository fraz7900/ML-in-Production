# T-041 S4b: who gets into the room, by kind of call

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Branch `agent/T-041-s4b-room-rules`, already checked out in the current folder; packages installed. It is #206 (`aa65f224`, calls know their kind) plus S4a (`6c88caa0`, the column `email_confirmed_at`). CRITICAL area (`rooms/**`).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): the design `ship/reports/review-artifacts/T-041/t041-s4-rooms.md`: sections **2, 5 (locks), 7, 8 (S4b and the mutants), 9, 11**; D-292, D-299, D-302, D-340 in `ship/decisions.md`; `docs/project-map.md`; `tasks/T-041.md`.

## What it is for
A room token opens the call's sound; the join check removes people who may not be there. Both ask today about a friendship, and a practice call has none: the token route answers 500 and the join check throws everybody out. This slice makes both ask by kind. **For calls between friends nothing changes: same reasons, same order, same replies, same queries.** Practice calls stay switched off, and no server code writes `email_confirmed_at` yet, so every practice token is still refused after this slice.

## Build (section 2 of the design)
1. `rooms/eligibility.ts` with one function `roomDecision(db, services, stage, context)`: friend = today's facts, unchanged; practice = one statement that reads all facts AFTER the last wait for a lock; `open`, unknown kinds and a friend call without its friendship row = refused, no default branch that allows.
2. Used in the places of the table in section 2 (`rooms/routes.ts`, `rooms/join-check.ts`). Check its line numbers against the code; #206 has moved some. `lockCall`'s declared type becomes `FriendRow | null` (the one line in `calls/`).
3. Every practice refusal answers 403 `not_accepted`, the same body for every reason; the exact reason goes into the log as a fixed code (`logCode` on `HttpError`, `app.ts`, `logging.ts`), never with an id, a name or a language.
4. The contract functions of `@yaarian/shared` (`talk.ts`) decide; do not write their rules a second time. `packages/shared/**` is not changed. If something is missing there, stop and tell me.
5. The four small points of S4a (F-T-041-541 to 544, `data/reviews/s4a-opus-r1.json`; probes in `T-041/s4a-opus-r1/`): the privacy test covers the routes that it skips, finds the time also as a number and in base64, says its limits, and has its own title. If this makes the slice too large, it becomes a second branch on top; tell me.

## Tests first (section 8, S4b 1 to 5) and mutants
`rooms-kind.test.ts` with the shared fixture `test-practice-call.ts`. Every practice fact wrong, one at a time; an email missing for the caller, then for the callee; set back to NULL during the call; a block or a switch-off that commits while the token waits for its lock. The mutants of section 8 that belong to S4b each turn a test red.
Unchanged and green: the list "Unchanged and green" in section 8. For friend calls: compare replies and the list of SQL statements with `aa65f224`.

## Limits
- About 400 lines (160 + 230). If it becomes clearly more, stop and tell me how you would cut it.
- Not in this slice: attendance (S4c), the loop of 30 seconds (S4d), blocks and restrictions of a running practice call (S5), the app, migrations, packages.
- Checks: typecheck, lint, the suites named above in two or three commands side by side with at most 2 workers in total, `bash scripts/check.sh`. Other agents use the test database; repeat a time-out by itself.
- Commit WIP locally; push once, when all is green; no pull request (D-308); its text into `data/pr-s4b-body.md`.
- So that the guard dcg can judge your commands (D-331): new scratch files with the Write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable. A blocked command: that step ends and you tell me the code; a blocked git command: you WAIT. Nobody uses `dcg allow-once`. No `git fetch`, no install, no `sudo`, no deletion except own scratch with `agent-scratch-clean`. Nobody pushes to `main`.

Finish with a short message: head, lines, what each test proves, results, and everything the design left open.
