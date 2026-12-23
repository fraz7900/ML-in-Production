# #167, last pass: the two-phone LiveKit runs beside the shared one (D-285)

Branch `agent/T-020-two-phone-media`, from `25b97645`. Goal: a person can run the two-phone call test without stopping, restoring or removing anything
that other people use. That makes most of the runbook's dangerous steps disappear instead of patching them.

Why: F-T-020-401 (a retry leaves the shared LiveKit stopped) comes from stopping it at all. #190 proved that a second LiveKit works beside it on host
ports 17880 (signalling) and 17881 (audio over TCP), with container port 17881, because LiveKit announces its own TCP port to the phones.

## Change

1. `infra/docker-compose.two-phone.yml`: project `yaarian-two-phone`, `127.0.0.1:17880->7880` and `127.0.0.1:17881->17881`, LiveKit's TCP port 17881,
   `force_tcp`. For the exact form see `git show origin/agent/T-039-s0-tcp-probe:projects/yaarian/infra/docker-compose.tcp-probe.yml`.
2. `scripts/two-phone-run.sh`: phone ports 17880 and 17881 map to the same numbers on the computer; the backend and Metro ports stay as they are. It
   checks the exact container, its health, its `LIVEKIT_CONFIG` entry and these two loopback publications, as today.
3. `docs/two-phone-run.md`:
   - Every step that stops, starts or restores the shared LiveKit goes away, and with it the yes/no note. Say once that the shared services are only read.
   - Start: refuse if a `yaarian-two-phone` container is RUNNING. A stopped one from an earlier run may be replaced by `up`: that project name belongs
     to this test only.
   - Note the container's ID after the start (F-T-020-402). At the end: first save its log to a git-ignored file under `data/` (404), after checking that it
     holds no token or key, then `docker stop <that ID>`. Nothing is removed. No `rm`, no `down`.
   - The backend for this test gets `LIVEKIT_URL=ws://127.0.0.1:17880`; say where it is set, and that the shared backend configuration is not edited.
4. Tests: change the doubles and expectations to the new ports. Drop only tests whose step no longer exists, and list each one with its reason. Add for
   F-T-020-403: the runbook holds no `rm`, `down`, `--remove-orphans`, `--volumes`, or any stop, start or restart command on the shared project, and the only stop names the
   noted container. Commit the reproduction of 401 (`pr167-opus-r4.py`) first as a failing test, in a form that fits the new text.

## Limits

Start, stop or change NO container; `docker compose config` and read-only `docker ps`/`inspect`/`port` are fine. No phone, Gradle or new package. Files: the
two compose and script files, the runbook, and their tests. `infra/docker-compose.yml` stays unchanged. The text gets shorter, not longer.
Run both Python checks, the jest `twoPhone` files, `bash -n`, typecheck and lint. No delete except your own git-ignored scratch with
`agent-scratch-clean`; no `dcg allow-once` and no way around a dcg block. Nobody pushes to `main`, force-pushes or deletes it.

Push the branch and update the PR text (`gh api -X PATCH repos/fraz7900/ML-in-Production/pulls/167 -F body=@<file under data/>`): what the setup is now, findings 401 to 404
with their commit, dropped tests with reasons, what is not verified. Do not merge.
