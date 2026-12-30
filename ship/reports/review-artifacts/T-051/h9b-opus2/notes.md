# T-051 H9b, round 2 (delta), Opus: what was run and what it said

Head `1da102c60b944318caaad86dee31bf12aca9bcc9`. Computer: Ubuntu 26.04, uutils `timeout`, `date`, `env`, `stat`; GNU ones as `gnu*`. Docker 29.10.0.

## Programs
- `adapt.py` makes the round 1 programs fit; its tables are the full list of changes. In short: settings go into a file (mode 600) given as argument; stand-ins find their case beside themselves, because `env -i` takes the variables away; `df` answers one column; 124 and 137 count as an end by the last limit; each slow case has a copy and ports of its own.
- `more.mjs`: my new cases for `probe.mjs` (names begin with `r2`). `own-faults.mjs`: my faults for `mutate.mjs`.
- `real.mjs`: the real set. `lock-users.sh`: two users, one lock. `repair.py`: the proposed repairs on a copy.
- `together.mjs one|probes|faults|two|last|repaired` runs them side by side.

## Results
- `regression.py`: 9 of 9 green (all red at the round 1 head).
- `duration.py`: no address in the command line or environment of any child, also with exported old names. TERM: nothing left, no call after it, the next look starts. KILL of the outermost process: the look inside goes on to its own limits and holds the lock. A replaced script: the second look says `lock not ok`. A hanging `date`, `awk`, `curl` or `flock`: exit 124 at 40.0 s, nothing left. Docker, df and free hanging: 28 s. A `timeout` that hangs itself cannot be helped (`hang-all`, `hang-timeout`).
- `probe.mjs`, 160 cases, with GNU tools and with uutils: the same calls in both. No call for a thing that was not well, except the stand-ins that lie by ending 0 without doing their work (`flock`). No good answer of ordinary tools was refused: a time without a fraction or with one decimal, `df` at 5 % and 100 %, the real `df`, `free` and `date`. Slow but well (11 s, 9 s, services 3 s): 26 s, all three called.
- New start: HOME missing, PATH missing, odd `DOCKER_*`, exported functions, `BASH_ENV`, `SHELLOPTS`, `POSIXLY_CORRECT`, blanks and a star in both paths: as it should be. `--clean` given by a person: right answers, but no last limit.
- Settings file: no last end of line, a name twice (the last wins), `= ? & # %20`, a link, mode 400: good. Windows ends of line, a blank before a name, 640, 604, 000, a pipe, `/dev/null`, a folder: `settings not ok`. 20 MB: 6 s. Quotes or a blank round an address: that call `not ok`.
- The first ten cases of the first probe run said `lock not ok`: a mistake of my adapter (one project name for all). Corrected and run again: right.
- Real set (`yaarian-set-rev7-o1`): all well, exit 0 in 0.7 s; PATH alone, own session, from `/`: the same; a report that is not urgent: exit 0; an urgent one: only `/urgent` stays away; opened: exit 0; Redis paused: only `/well` stays away, 1.2 s. Nothing left inside the server's container.
- `look.test.ts` 10 of 10 in 85 s; `npm run typecheck` exit 0; `tsc` on `look.test.ts` exit 0. Lint: 5 errors, all in untracked scratch of earlier reviews in this folder (`services/backend/data/t052-sp-o/`), none in tracked files.
- By chance red? The control and about 50 faults ran 12 side by side; no case went red that the fault does not explain.

## Two users, one lock (F-T-051-1100), `lock-users.sh`
```
fs.protected_regular=2
/run/lock 1777: user 1000: looked; then user 0: lock not ok, a minute later: lock not ok
/run/lock 1777: user 0: looked; then user 1000: lock not ok, a minute later: lock not ok
/run/lock 1777: user 1000: looked; then user 1000: looked, a minute later: looked
/run/lock 0755: user 1000: lock not ok; then user 0: looked, a minute later: looked
```
With the repaired copy the first two say `looked` each time.

## Planted faults that no case saw
Mine (24 count; number 20 gave my parallel runs one lock and says nothing): 02 `DOCKER_*` not kept; 04 `--noproxy` gone (`env -i` covers it); 05 a file the group can read; 06 the last line without an end lost; 08 any project name; 09 docker's time not looked at (`date` covers most); 13 any percentage in `df`'s answer; 19 the inner limits leave the process group; 21 a file that is no file; 22 a start in the future; 23 and 24 the default project and port.
Of round 1's 27: no limit on `docker logs`, no limit on `erase check` (both were seen in round 1), `df`'s path unquoted. The other 24 are seen.

## Repairs tried on a copy
- 1100 (open for reading, make it only when missing, must be a file) and 1101: probe right, `look.test.ts` 10 of 10.
- 1102 with `timeout -s KILL 40`: thrown away. uutils sends the KILL to bash only, so even helpers that obey TERM stay and keep the lock.

## Left behind
Empty lock files in `/run/lock`: `yaarian-set-rev7-o*-look.lock`, and `yaarian-server-look.lock` (from the planted fault "the project setting is ignored").
