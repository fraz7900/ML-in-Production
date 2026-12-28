# Review brief: T-052 E6 part 2, S6b2b (the switch: `ERASING=all` starts)

You are a fresh reviewer; you did not write this. **Head** `fffd8936ccfd2e6a25210a22e40f954fec0e00cf`, **base** `af0d20de982cf93dc2b99a358b2e6407258f94c0`. 142 added, 41 deleted lines. Its tree is that of `1571cb55ce501a1e9a987216e28dedeaa9b99e8a`.

**Read first** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D; in
`ship/reports/review-artifacts/T-052/`: `e6-design.md` sections 5, 6, 8; `e6-s6b-brief.md` (S6b2) and `e6-s6b2-next-brief.md` part B (what was asked); `e6-s6b1b-r1-opus/result.json` (its three MINOR are closed here); the builder's text last
(`e6-s6b2-build/pr-s6b2.md`).

**What it is.** From this slice on a server with `ERASING=all` erases for good, by itself, everything that is due: friend requests, chats, consents and calls of ended pairs, profiles, bare friendships, the last stamp. Until here the
start refused the setting. All steps are reviewed; here they are let loose together. So this is the last look before data goes that nobody can bring back.

## Try to break these
1. **The whole chain, with the real server** (`src/index.ts`, `ERASING=all`), a world with living and ended people side by side: does anything of a person who is still there go, or anything of a pair that is only ended for a day? Does everything
   go that must, and what is left of a deleted account at the end, table by table, against the design?
2. **The setting:** every other value, an empty one, capitals, spaces, missing in production and in development; `off` and `chats` do exactly what they did; can `all` be on by accident?
3. **The README** as the only guide of a person who has never seen this: is every sentence true of the code at this head (each mode, what stays, "only this build or a newer one", practice, the restore steps)? A step that is missing or in the wrong
   order counts. Is there anything a person must do or know before setting `all` that it does not say?
4. **F-T-052-1800:** a stop at any moment, also during the questions: how long can `close()` take at most now, and does the server's end wait for it as before?
5. **The new tests** (1801, 1802, the three stop cases, the real server's start): does each hold what its name says, with a fault different from the builder's? Can one be red for a right program on a slow machine?
6. **One thing left open** by the review of S6b1b: in one of 300 random worlds the loop said `erase_failed` once, unexplained (`e6-s6b1b-r1-opus/`). Find out what it was: a step that met a lock and is done the next minute, or something that fails again and again?
7. Six faults of your own.

**Run:** `src/safety/erase`, `src/config*.test.ts`, `src/lock-sites*.test.ts`, `src/logging*.test.ts`, the tests that read the README, typecheck, lint. I run the whole suite myself.

**Findings, form of the report, work rules:** as in `e6-s1-review-brief.md` from "**Findings:**" on; answers to 1 to 7. A new log file name written out each time; no variable in a redirect; no loops with log names.
