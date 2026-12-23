# One run with the real Docker before the phones (corrected list)

The list is missing in both pull request texts. From `projects/yaarian`, by an agent, only the project `yaarian-phone-test`.
No phone test may run at the same time. OWNER = `/tmp/yaarian-phone-test-livekit.lock.owner`.

0. `docker compose version`; `docker image inspect livekit/livekit-server:v1.14.1 --format ok` (if missing: `docker pull` it
   first, because the tool gives the whole start only 90 s); `docker ps` (note the ordinary containers);
   `docker ps -a --no-trunc --filter label=com.docker.compose.project=yaarian-phone-test` (note how many, and the id).
   More than one: STOP and ask, because Compose may remove one of them (F-T-039-1042).
1. T1, T2, T3 = three times `openssl rand -hex 16`. `bash scripts/phone-test-livekit.sh start T1`
   -> last line `OK: ... healthy ...`, exit 0; `ls -l OWNER` is `-rw-------`, its content is T1 and the full container id.
2. `bash scripts/phone-test-livekit.sh check` -> `OK: ...`.
3. `... start T2` -> `Already running`, exit 3; OWNER is unchanged (still T1).
4. `... stop T2` -> `Nothing of this run is running; ...`, exit 0; `docker ps` still shows the container.
5. `... stop T1` -> `Saved log`, `Stopped container <id>`; `docker ps` does not show it, `docker ps -a` shows the same id, exited.
6. `... start T2` -> `OK`, THE SAME id as in 1 (the stopped container is used again); `... stop T1` leaves it; `... stop T2` ends it.
7. By hand: `... start` -> `OK`; OWNER does not exist any more. `... stop T2` leaves it. `... stop` ends it. `... stop` -> `Nothing runs.`
8. Broken off: `... start T3`, and Ctrl-C while Compose says "Waiting"; at once `... stop T3`
   -> it ends the container or says `Nothing runs.`; 15 s later `docker ps` shows none. Twice: once early, once late.
9. The tool dies: the same with `kill -9` on the script's number instead of Ctrl-C, then `... stop T3`
   -> `waiting for it to finish`, then stopped; 15 s later none.
10. `docker ps` as in 0: the ordinary containers have the same ids and were not restarted.
    `docker ps -a --filter ...` as in 0: the same id, nothing removed.
11. `npx tsx scripts/phone-call-test.ts --stop` -> `No previous phone-test run to stop.`

Not in this run, because it needs a removal that a person must allow: an old container (another LIVEKIT_CONFIG) and `docker rm <id>`.
