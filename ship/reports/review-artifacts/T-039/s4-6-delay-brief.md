# T-039 S4.6: a small program that makes the USB connection slow (D-324)

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Branch `agent/T-039-s4-6-delay`, checked out in the current folder, created from `93c1fc02` (the phone-test runner, PR #204, not merged yet); packages installed.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `ship/reports/review-artifacts/T-039/reachable-test-server.md` section 6; `t039-s4-harness.md` sections 0, 1, 3, 5, 6 in the same folder; D-302, D-305, D-324 in `ship/decisions.md`; `docs/project-map.md`.

## What it is for
The server will end a call after 30 seconds with only one person in it. We must know whether a healthy call can take that long to begin on a slow connection. The two test phones are connected by USB; between the cable and our local servers goes this program, which delays the bytes.

## Build
`projects/yaarian/scripts/phone-test-delay.ts` and its test beside it, in the manner of the other `phone-test-*.ts` files. About 250 lines with tests.
1. It listens on `127.0.0.1` only and passes TCP connections on to a target on `127.0.0.1`. A listen address or target that is not loopback is refused. No package, only Node's `net`.
2. Settings per direction: a fixed delay (0, 100, 300, 1,000 ms), a limit in bytes per second, and "hold everything for N seconds" that can be switched on once while it runs.
3. Order and content of the bytes never change. Half-closed connections, errors and slow readers are handled (`pause`/`resume`), memory for each connection has a limit. Closing it closes all connections; nothing keeps the process alive.
4. It writes no content of the connections anywhere: only counts, times and fixed words. The traffic contains sign-in keys and room tokens.
5. A function to use from the runner, `startDelay({ listenPort, targetPort, ... })`, that gives back `{ port, set, hold, close }`. Do not change the runner itself; say in the text of the pull request which lines it will need (S4.4 does that).

## Tests first
With a local echo server and with a WebSocket exchange over the program: the measured delay per direction (tolerances that hold on a busy computer, never an exact time); bytes equal for 5 MB in odd pieces; the limit; hold and release; both kinds of close; 50 connections; refusal of `0.0.0.0` and of a foreign target; nothing left open afterwards. Each test ends within a few seconds.

## Limits
- No phone, no `adb`, no `sudo`, no firewall, no Docker, nothing that listens beyond loopback.
- Checks: typecheck, lint, the tests of `scripts/`, `bash scripts/check.sh`; at most 2 workers. Push once, when all is green; no pull request (D-308); its text into `data/pr-s4-6-body.md`.
- So that the guard dcg can judge your commands (D-331): new scratch files with the Write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command: that step ends and you tell me the code; a blocked git command: you WAIT. No `git fetch`, no install. Leave the data of earlier reviewers alone. Nobody pushes to `main`.

Finish with a short message: head, lines, what each test proves, results, open points.
