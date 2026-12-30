# T-051 H9b, round 3 (delta), Opus: what was run and what it said

Head `83cf89fe1275099fa1170b3409681a69d4f6c54e`. Ubuntu, bash 5.3.9, uutils `timeout` 0.10.0, GNU one as `gnutimeout`; in the container Debian's bash and GNU tools.
Each program names its command in its first lines. No tracked file was changed: faults and repairs were planted in temporary copies.

## Programs
- `probe.py ids|start|signals|early|limits`: look.sh with stand-ins. `faults.py`, `faults.py repairs`: planted faults and proposed repairs.
- `checks.py`: look.test.ts whole in three parts side by side, typecheck, lint. `real.mjs`: the real set. `lock-users.sh`: two users.

## The first shell that stays
- Exit: 0 all well, 1 something not well, 124 last limit, 124 (uutils) or 143 after a TERM. TERM once, twice at once, twice 0.3 s apart, five times, with a deaf helper: ends at once, nothing left, next look exits 0.
- 150 TERMs around the end of an ordinary look: never 0 with a call missing, never anything left.
- A process in the caller's own group stays. The group killed is the job's own number, so it cannot be another's.
- Very early TERM: F-T-051-1190.
- An exported `SHELLOPTS=errexit` makes a good look exit 1, since the last `kill` finds nothing; all three calls are made. Nobody does this; not a finding.

## The fresh shell
Relative path from another folder, from `/`, PATH alone, script on stdin, exported functions `say`, `main`, `curl`, odd `DOCKER_*`, POSIXLY_CORRECT, `SHELLOPTS=monitor`, a settings file with blanks, quotes and a line break in its name: right each time. `DOCKER_HOST` arrives. No environment at all: bash's own PATH, the real docker is found.

## Limits, counted and run
- First part 5+9+6+3+6+5 = 34, second 16+5+14+5 = 40: the comment is right. `date`, `awk`, `cmp` have only the last limit. A call follows only a good answer, so the second part really reaches at most about 38.
- All slow and good at the same time: exit 0 after 34.9 s, all three called. All slow with every curl hanging and deaf: 37.5 s, all 13 lines. docker, df, free and curl hanging and deaf: 30.0 s, all 13 lines. The last limit: 42.0 s. The same with GNU timeout.

## Planted faults in the changed lines
Red: group not killed; last limit 60 s; exit always 0; settings file not held; curl's limit 50 s; empty authority; no `--disallow-username-in-url`; clock's exit; more arguments; lock may be a folder; lock opened for writing; TERM not passed on; the nine of 1103 and 1117.
Not seen: `/proc/self/fd/8` not asked for its kind (a second guard behind `[ -f "$1" ]`); curl's limit leaves the group; `DOCKER_*` not kept; no second wait after a TERM (the kill does the work); `main` without its own `exec 2>/dev/null` (inherited anyway); `-o /dev/null` gone (F-T-051-1191).

## look.test.ts against 926e6d63b
Every row and assertion of then is there. One stand-in is weaker: the service's body `x` is gone (1191). Changed because the brief says so: 256 MB available is now not well, so "all well" has 257.
Red by chance: about 28 copies, 12 side by side, gave no red that the fault does not explain. Margins: refusal under 2 s (measured 0.01 s), the held settings file 5 s, a sign 10 s, "restarted lately" 10 s. The one real risk is 1192.

## The real set, `yaarian-set-rev9-o1`
All well 0.9 s, exit 0; PATH alone, own session, from `/`: the same; GNU timeout: the same; Redis stopped: `ready redis call_well` not ok, the other two called; started again: exit 0, all three. Nothing left inside the server's container. Containers and network are gone.

## Left behind
Empty lock files in `/run/lock`: `yaarian-set-rev9-o-p0` to `-p27`, `yaarian-set-rev9-o1` (each `-look.lock`); `yaarian-server-look.lock` was there before.
