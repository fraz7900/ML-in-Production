# T-041 S5h (server): a block that is stored answers 204

Yaarian is a friends-first calling app; calls are switched off. When a person blocks somebody during a call, the server stores the block and ends the call in one transaction, then tries to close the call's room. If the room is not closed at once, it answers 503 today, although the block is stored; the app then has to say "We don't know if this person is blocked." That is honest but needlessly frightening. **My decision (D-472): once the block is stored, the answer is 204.** The clean-up of the room is recorded in the same transaction and goes on by itself.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/pr-t041-s5e-body.md` (the table of what the app shows), `t041-s5-design.md`, `t041-s5a`-texts there, D-004, D-345, D-363, D-444, D-472 in `ship/decisions.md`, the paragraph "Accepted limitation: media termination" in `PROJECT.md`; the code `services/backend/src/safety/routes.ts`, `calls/end.ts`, `rooms/media.ts`.

**Branch:** new `agent/T-041-s5h-block-answer` from `4326f222`. Your folder: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design` (its name is old; clean, detached there; folders of others in `data/` stay).

1. **First write down** (in the text): everything that hangs on that 503 today: tests, scripts (`projects/yaarian/scripts`), log lines and alerts, the order of events, how long the request waits for the room. If something real depends on it, stop and tell me.
2. **The change:** after the commit the answer is 204, whatever becomes of the room. The server still tries to close the room at once, as today, so that sound ends as early as it can (a person who blocks must not be heard a moment longer than now): decide whether the request waits for that first try (as today, with its limit) or not, and say why; the recorded clean-up, its retries and its alerts stay exactly as they are. A block that is NOT stored (503 of the database, a limit) still answers as today.
3. **Nobody learns more:** the blocked person sees and measures what they do today; the twin tests stay whole.
4. Hanging up ("End", D-444) stays as it is.
5. README and comments that name the old answer.

About 100 lines, half tests; past 150 tell me. CRITICAL (`safety/**`, `calls/**`, `rooms/**`). Tests: the room cannot be closed (LiveKit refuses, is slow, is silent): 204, the block stands, the clean-up is recorded and done by the next pass, the alert as before; the block that could not be stored; the repeat; `block.applied` before the answer as today. Each with a deliberate fault.

Checks: the touched files, block, safety, calls-end, twin, races, lock scans; typecheck, lint, `check.sh`, `npm run test:e2e` once; one full backend suite at the end (look first: `pgrep -af "maxWorkers=3"`, `pgrep -af "phone-call-test.ts"`). Commands, scratch, the user's phone test, text (`data/pr-t041-s5h-body.md`) and finish as in `s6a0-brief.md`; tools only from `node_modules/.bin`, never `npx`.
