# Replay: review of the erasing job, T-052 F6e, at 10feaa11

From the root of the worktree. PostgreSQL 16 on 127.0.0.1:5432, only the database `yaarian_f6eo_test`.
`TSX` = `projects/yaarian/node_modules/.bin/tsx`.

1. `npm run build:shared` in `projects/yaarian`.
2. `TSX data/f6e-o/create.mts` makes the database.
3. `node data/f6e-o/run.mjs "a,b" "c"`: each argument is a lane, lanes run side by side. Output in `<name>.log`.

| Question | Run | Notes |
|---|---|---|
| Limit of the transaction, 578 | `holds`, `traced`, `defer`, `fail` | timing: alone |
| Without the option nothing changes | `same` | compares with the base `db.ts` in `old-db.mts` |
| Mark, 780 | `bonly`, `mark` | |
| Queue, 602 | `full`, `small`, `trip`, `triptwo` | `trip` had 2 unexplained rounds in one slow run |
| Too early or must stay | `clock,f1`, `pairs`, `more`, `stay`, `agedroute` | |
| Step, planner, load | `step`, `stats`, `timing`, `loop`, `plan` | timing: alone |
| Command | `queue` | needs the schemas of `f1` and `clock` |
| Heard or not | `hear` | only the first case counts; the others start with nothing left to erase |

`b` ends with an uncaught error in the imported `traced` (expected); `bonly` is the same without it.

**730.** `clean/` is `git archive HEAD` with a linked `node_modules`.
- Red: `node data/f6e-o/clean.mjs`. It needs a copy WITHOUT `services/backend/dist` and stops otherwise. The run left a build there, so unpack a new copy first. Output of my run: `clean.log`.
- Green with the repair: `node data/f6e-o/repair.mjs`, output `repair.log`.

**Own faults.** `node data/f6e-o/plant.mjs none hourEarly ...`, one by one. List in `faults.mjs`, put in while loading by `plant.config.mjs` (file cache off), proof of loading in `marks.log`, output in `plant-<id>.log`. The first `lineStops` was not a fair fault (unused SQL parameter); the repaired one is red. `plant-all.log` still shows the first run.

**End.** `TSX data/f6e-o/drop.mts` drops `yaarian_f6eo_test` by its full name.
