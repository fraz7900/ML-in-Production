# Can erasing stand still unheard? The check left open in t052.json

Head `10feaa11241e65f13742db62d14a9427874803a7`, checked before the run. **All eight cases as expected, end code 0, 10.8 s, no new finding.** This replaces the first `notVerified` entry and the "partly verified" of answer 3 in `t052.json`, and the note on `hear` in `REPLAY.md`. The verdict there (FAIL, for 730) does not change.

**How.** `hear.mts`, changed with the Edit tool under D-583 (dcg code 737799). Real loop, real logger, real `check`, real PostgreSQL; the failures are injected as errors in front of the query. Each case has its own schema with 40 chats that ended 59 h 56.5 min ago. The loop's clock is injected and the ends are moved one minute back after each minute, so the chats pass 60 hours at minute 4 (counted from 0) of 8. The cases ran side by side. The probe ends with 1 if a word, an exit code, the number erased or the trying of steps differs from what is expected.

| Case | Expected | Happened |
|---|---|---|
| List of due chats always fails | `erase_failed` each minute, `erase_late` too from minute 4, `check` 1 from then | the same; 0 erased |
| Question for late chats always fails | `erase_failed` each minute, erasing goes on, `check` 0 | the same; 40 of 40 erased |
| **Every step fails** | steps go on being tried, `erase_failed` each minute, `erase_late` too from minute 4, `check` 1 from then | the same; 320 steps tried, 0 erased |
| Line cannot be moved | `erase_failed` each minute, `check` 1 from minute 4 | the same; 0 erased |
| Database away | `erase_failed` each minute; `check`, with the database back, 1 from minute 4 | the same; 0 erased |
| Line waits for the clock (75 h old) | `erase_waits_for_clock` each minute, `erase_late` too from minute 4, `check` 1 from then | the same; 0 erased |
| **List takes the whole 10 s** (10,000 ms on the injected clock) | no step, no word at first, `erase_late` from minute 4, `check` 1 from then | the same; 0 erased |
| Control: nothing fails | no word, all erased, `check` 0 | the same; 40 of 40 erased |

All words said by the loop also came out of the real logger. The logger has its own limit of one line a minute by the real clock, so the log shows each word once; the count by minute is taken at the loop.

**Worth knowing, not a finding.** When the list takes the whole 10 seconds, nothing is said until a chat is 60 hours past its end: up to 12 hours after it became due, and 12 hours before the 72 hours are over. That is what the README promises for `erase_late`. With 100,000 friendships the list took 0.8 s (`plan.mts`).

**Not covered.** A list that is really slow, instead of a moved clock; a real wait of hours.

**Replay.** `TSX data/f6e-o/create.mts`, `node data/f6e-o/run.mjs hear`, `TSX data/f6e-o/drop.mts`, with `TSX` = `projects/yaarian/node_modules/.bin/tsx`. For a second run drop and create the database first (the schemas `shear0` to `shear7` are not reset). Output: `hear.log`.
