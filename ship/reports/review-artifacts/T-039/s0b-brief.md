# T-039 S0, on its own: the test LiveKit for phones, and the proof that audio runs over one TCP port

Branch `agent/T-039-s0-tcp-only`, from `main`. It replaces #190, which was built on the parked #167 (D-287). One PR, about 400 changed lines.
Spec: `tasks/T-039.md` (S0). Later, S4 (the two phones) uses the same setup.

## Take over from #190 (`origin/agent/T-039-s0-tcp-probe`, at cad7230d)

`scripts/e2e-media.ts`, `scripts/e2e-media-tcp.ts` and `scripts/e2e-media-tcp.test.ts` under `projects/yaarian/`: the same content, unless something below changes it.
Nothing else from that branch; above all nothing of #167 (`two-phone-run.*`, `check_two_phone_run.py`, `docker-compose.two-phone.yml`).

## One LiveKit setup: `infra/docker-compose.phone-test.yml`

- Complete on its own: used as `-p yaarian-phone-test -f infra/docker-compose.phone-test.yml`, without the base file. Same image version as the
  base file; a test compares the two.
- Exactly the proven settings (`docker-compose.tcp-probe.yml` on top of `docker-compose.two-phone.yml` in #190): the same `LIVEKIT_CONFIG` with `tcp_port` 17881,
  `force_tcp`, `node_ip` 127.0.0.1; the same `command` with `--node-ip`; ports `127.0.0.1:17880:7880` and `127.0.0.1:17881:17881` only; the same health check and limits.
- Only the LiveKit service. No variable changes a port.

## One script: `scripts/phone-test-livekit.sh start | check | stop`

It exists so that nobody copies a container ID between terminals (F-T-020-421).
- `start`: refuses if a `yaarian-phone-test` container is running, or if 17880 or 17881 is taken (say which one, and that nothing was changed). Then starts
  LiveKit, waits until it is healthy (at most 60 seconds), and writes the full container ID to a git-ignored file under `data/`. Then does `check`.
- `check`: the noted container is running and healthy, has exactly the expected `LIVEKIT_CONFIG` entry (whole line) and exactly the two loopback
  publications. Never prints `docker inspect` output: it holds the development key.
- `stop`: stops only the noted container, and only if it carries the label of project `yaarian-phone-test`. Before that it saves its log under `data/` and counts lines with a token
  (`access_token`, `eyJ`) or the development key; anything but 0 is said clearly, with "do not share this file". A second `stop` says that nothing runs, exit 0.
- It never removes a container, and never names, stops or starts anything of the project `yaarian`.
- `set -euo pipefail`, quoted variables, a clear message and a non-zero exit for every refusal.

## Tests first (red, then green)

With a docker double, in the style of the existing Node tests in `scripts/`: every refusal above; the noted ID is used; a wrong label, a wrong port, a wrong
configuration line and an unhealthy container are refused; `stop` twice; no output holds the key. A list of every docker verb the script uses, so that `rm`,
`down`, `restart` or a command on `yaarian` fails the test. A test that `docker compose config` of the new file has only these two loopback ports.

Then the real run, beside the shared LiveKit, which must not be touched: `start`, the TCP check (`e2e-media-tcp.ts`) three times, `check`, `stop`, `stop` again. Put the
output in the PR (no key, no token). The stopped container stays; say its name.

## Limits

Docker: only the three script commands above, `docker compose config`, and read-only `ps`, `inspect`, `port`. No Gradle, no phone, no new package. No delete except your own
git-ignored scratch with `agent-scratch-clean`; no `dcg allow-once` and no way around a dcg block. Nobody pushes to `main`, force-pushes or deletes it.
Open the PR (not a draft), say that it replaces #190, and do not merge or close anything.
