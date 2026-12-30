# T-051 H6, round 2, Opus: what was run at eb9217af8 (2026-12-30)

Programs: `prepare.mjs` (makes `probe.test.ts`, `table.test.ts`, `mutants/`), `more.mjs` (faults 41 to 48), `sets.mjs` (three real sets),
`images.mjs`, `real.mjs`, `faults.mjs`, `walk.py`, `par.mjs` (runs parts side by side). From `h6-opus2-cut/`, read first and changed:
three sets instead of one, steps `hand`, `crash`, `neverstarted`, `bashonly`, `nolabel`; cases 1137 to 1139; faults 21 to 48; the long
rows in four shards; at most four walks at a time. Adapted to the new tags: `:pending` is `:pending-deploy` or `:pending-back`.

## Checks
- `server-command.test.ts`: 100 of 100, run in parts (95 short rows; the five rows that cut at every call one by one, 134 to 222 s each
  on the loaded computer). In one piece it did not end within 280 s beside typecheck and lint: my limit, no red row.
- `migration-back.test.ts` 2 of 2, typecheck 0, lint 0, `bash -n` 0.
- `probe.test.ts`: round 1 cases 9 of 9 green; red: 1130, 1131, 1132 (two), 1133, 1134, 1135, 1136, 1137 (two), 1138, 1139.
- `walk.py`: 72 walks, one finding (seed 4, STUCK, the state of 1130). Control with fault 16: OLD in seeds 2008 and 2014.

## 1130 on the real set (first try, and again in a second story)
`real2: up deploy:t051-h9a cut:SIGINT:waiting:1200:deploy:h6-rev10-o-slow deploy:h6-rev10-o-fixed ...`
```
deploy fixed -> 1  stopping the server / fault: deploy_refused: migration_changed: 048_rev_new.sql is not the file that another kept
                   image has. The server is left stopped; see README.md
tags: live=slow pending-deploy=fixed ready=t051-h9a      database: 048_rev_new.sql (from slow)
back         -> 1  back_refused: 048_rev_new.sql: -- back: no: run the steps
deploy slow  -> 1  migration_changed: 048_rev_new.sql is not the file that another kept image has. Nothing was changed
deploy fixed -> 1  the same
```
`slow` is the very image whose file was applied. Way out, tried: tag `slow` as `:live` by hand and `server up -d --wait`; then
`deploy slow` says "is running and ready already" and the mark goes.

## Other real stories
- h3a, then h9a with 200,000 rows, `back`, a deploy that fails and goes back by itself: right version each time, rows kept. Server away
  about 9 s in a normal deploy (19.1 to 28.3).
- SIGHUP 0.3 s into the wait: status right, one line. A second container (created, by hand): status says it; `deploy yes` says "running
  and ready already" and leaves the second container; status then says "run the command again" for ever. `back` removed both.
- SIGINT in the wait of a `-- back: no` migration of 4 s, `back` at once: refused after the stop, server left stopped (1031, 1050).
- SIGINT in the wait of `back` past `yes`: status right, `back` again goes on, does not turn round (1030, 1062).
- Signal 9 to the script's own process only: its child keeps the lock; status "is running now"; `back` then waited and worked.
- Signal 9 to the whole group 50 ms after "stopping": the old server still ran; status and `back` right.
- Migration lock held by another session: `database_not_asked` after 10 s, server stopped, as said; run again later: ready.
- Version put in by hand, its process ended three times over 18 s (Docker started it again, healthy): status "healthy yes, ready yes"
  and "the chosen version failed"; the next failed deploy went back to h3a, not to it (1137).
- Settings file that names `yaarian-backend:t051-h9a`: status exit 0, "back would start: t051-h3a"; `back`: settings_image_not_live (1131).
- Postgres and Redis created but never started: `deploy` and `back` say docker_does_not_answer (1140). Round 1: postgres_not_healthy.
- Relative paths, a blank in the path, only PATH, a caller's DOCKER_HOST and COMPOSE_FILE, `--clean` typed: all right.
- Paused container: status "not running", `deploy` right. An image without labels: image_without_commit, right.
- No settings value in any output (`real.mjs` looks for them).

## Planted faults: first case that saw it
Seen: 01 fail: keeping the version before; 02 a new version (mark kept after success: seen); 04 and 16 1031 1050 1064; 05 a failed `image
ls`; 06 running but not healthy; 07, 17, 44, 46 the stop gets 90 s; 09 1061; 11 1053; 19 1063; 20 1038 1057; 23 a `back` cut before :ready
moved; 29 a set started by hand; 30 a file that the database lacks; 31 way back shut; 41 a new version; 42, 43 healthy after three
restarts; 45 a line that only :live has; 47 a lost connection; 48 refuses wrong use.
Not seen by the short rows, nor (run) the long ones: 08 :previous not asked for the line; 25 `already` leaves :live; 28 the container's
image not asked. Not seen by the short rows; the long rows cannot reach them (by reading, not run): 03 no lock_timeout; 10 first of two
containers only; 12 way back asks without the lock; 13 a failed `up` ignored; 14 no 2 s wait for the lock; 15 status keeps the lock; 18
only the first refusal named; 21 and 22 the last line of status after a cut; 24 both marks, back counts; 26 `\r` kept; 27 paused counts as
stopped.
