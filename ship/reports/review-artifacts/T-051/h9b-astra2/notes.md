# T-051 H9b · Astra delta · 2026-12-30

Reviewed 926e6d63b..1da102c60. The slice starts at 17d6e5075. Only scratch copies were mutated. Run these from the worktree root unless otherwise marked. Keep the files under data/h9b-review2. The programs use only local stand-ins and loopback except for real.py, which starts the assigned local Compose project.

```
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 90 python3 -u data/h9b-review2/regression.py
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 380 python3 -u data/h9b-review2/checks.py real
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 455 python3 -u data/h9b-review2/checks.py delta
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 410 python3 -u data/h9b-review2/checks.py mutate
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 290 python3 -u data/h9b-review2/checks.py limits
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 95 python3 -u data/h9b-review2/overlap.py
```

From projects/yaarian the following passed 10/10 in 83.7 s.

```
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 150 npx --no-install tsx scripts/look.test.ts
```

The checks.py driver prints each child exit separately and continues. Check those exits and the observed calls. Probes are recorders unless they contain an explicit assertion.

## Replays and changes

* regression.py passed 9/9 in 48.8 s. probe.py moves the look settings to a private file with a space in the name, uses ports 57870–71 and project yaarian-set-rev7-a. Fake tools read their own fixed fixture after env -i. The isolated PATH supplies env, bash, stat and cmp. df simulates both formats. The final timeout can exit 124 or 137. duration.py used the file and kept the signal, process, replacement and managed-hang cases. Individual hangs were moved to the Opus probe.
* probe.mjs used a private file, isolated tool paths, GNU timeout/date and mawk, fake pcent, an embedded scratch path and serial cases with one project lock. The checks.py filter selects the relevant cases. The good receiver saw GET, Host and Accept only and empty bodies. No proxy requests. The fake Docker ignoring TERM with unresponsive readiness finished in 30.1 s. Docker, df and free stalled together finished in 28.03 s, with no session children. Individual curl, awk, date and flock sleeps each ended at 40 s with exit 124. The first version of delta.py attempted the next timer case before a TERM-resistant helper exited, so that second case did not start. limits.py separates them and waits for helper exit.
* Real set used docker-compose.try.yml, --pull never, yaarian-backend:t051-h9a, ports 57872–75. Healthy exit 0 with all three calls. An exclusive reports table lock gave exit 1 with only urgent absent. Paused Redis gave exit 1 with only well absent. No remaining check processes in docker top. Compose down succeeded and the temporary backend settings were emptied. Docker ps -a and network ls filtered by the project returned no rows.
* npm run typecheck and npx --no-install eslint . --ignore-pattern apps/mobile/data/** each exited 0 in projects/yaarian.
* The settings parser accepted a missing final newline, a symlink, absent HOME and spaced paths. CRLF with project, pipe and device failed closed. Last duplicate port won. Query equals survived, the fragment stayed local, and a raw space failed curl. A two-million-byte comment hit 40 s with no calls. Missing utilities exited 127. Exported curl function and odd DOCKER_* values did not change normal fake results. BASH_ENV ran before the script could clear it. Start with bash -p or a clean service environment. A copied script targeting a missing or unwritable lock directory reported lock not ok. Wide df and free columns, alternate heading and Z times with 0, 1, 6 and 9 decimals passed. Synthetic +00:00 failed. No observed Docker output required that form.
* A process killed with SIGKILL cannot clean up. Ordinary TERM worked. Only the forced kill of the supervisor allowed delayed calls. See limits.py for helpers ignoring TERM.

## Mutations

mutations.py and mutate.mjs run selected named tests using Node 24 on scratch copies of the current suite with its built-in settings-file fixture. Each restores the script before the next mutation. The original memory operator, urgent pipeline, exported variables, project, lock and df mutations were adapted to the new code. The three long curl, logs and erase timeout mutations from mutate.mjs were skipped. Each of the seven Astra replays was caught. Of 24 Opus faults run, only the unquoted df path survived the selected tests. The stand-in does not check the argument boundaries.

| Additional changed-line fault | Test result |
| --- | --- |
| Wrong backend name for logs | all well failed |
| Accept every file mode | settings failed |
| Remove six-digit cap | each thing failed |
| Require eight year digits | all well failed |
| Compare only first 59 bytes | each thing failed |
| Disregard readiness curl exit | each thing failed |
| Remove authority check | service failed |
| Disregard service curl exit | service failed |
| Ignore project setting | all well failed |
| Use wrong project for inspect only | all well, each thing and what still counts passed |
| Accept erasing=off alone | each thing passed |
| Delay overlap refusal by three seconds | second look passed |

At 926e6d63b the control passed. The final three faults above each failed the previous corresponding test. The slow scheduler risks remaining are the ten-second margin within the restart case and the real 15-second deadline on the overlap gate. No failure on the unmodified suite was observed.

Empty files left in /run/lock are yaarian-set-rev7-a-look.lock, yaarian-set-rev7-a-opus-look.lock and yaarian-set-rev7-a-wrong-look.lock.
