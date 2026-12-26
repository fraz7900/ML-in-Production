# T-051 J4: the staff command and the app's last line come into the version for the first test

Two steps, so that a repair after a review can still be merged plainly.

## J4a: `agent/T-051-j4a-staff-in` from `cd53900f` (J3b)
1. Merge `3471d419` (the staff line: K3a to K3b3 with K2f). The merge commit holds only the joining. Expected places: `config.ts` and the list of settings (`STAFF_ADULTS_ONLY` and what else the command reads), `db.ts`, the lock scans, the README.
2. The command is in the build and in the image: its entry in both lists of `check:image`; how the person who runs the server starts it in the container (one line in the README, tried); it uses its own small number of connections and they are counted in the sum of the pools (F-T-051-371).
3. In the joined version once with real parts: a report, a suspension while the server runs (the person's sockets close, requests end), a lift, a ban, a closed report; the server's log shows no name and no id.
4. The full backend suite, `test:built`, `check.sh`; then one image `yaarian-backend:first-test-3` (docker as in `h1d-brief.md`: build and run only, no pull, `--rm`, names `yaarian-j4-...`, 127.0.0.1), `check:image`, one start with the README's block, one run of the command in the container.

## J4b: `agent/T-051-j4b-app-in` from J4a, when I send the head of A7g
Merge the app's last line plainly; the full app suite with the walk (real React); `test:e2e` with a real deletion as in J1; the contract's words of mine if they are there by then.

At most 200 lines of your own beside the merges. Own test database `yaarian_j4_test`. Rules for commands and the way to finish as in `j1-brief.md`. Texts `data/pr-t051-j4a-body.md`, `data/pr-t051-j4b-body.md`. Nothing is merged into `main`. Open cases: stop once with options and your recommendation.
