# Review: T-051 contract repair, H12a and H10 (who may come in, and with which app), fresh Opus, CRITICAL (`auth/**`, `packages/shared/**`)

Yaarian is a friends-first calling app. For the first outside test a new phone gets in only with an invitation code, and the server can tell an app that is too old to update, without ever taking away what protects a person. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; D-496 and D-501 in `ship/decisions.md`; `data/reviews/t051-h10-0-opus-r1.json` (the contract failed on 61); under `ship/reports/review-artifacts/T-051/`: `h10-brief.md`, `h12-brief.md`, `h12a-fix-brief.md`; the builders' texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/pr-t051-h10-body.md` and `t-039-202-review-astra/data/pr-t051-h12a-body.md` (claims to be checked).

**Your folder** is in my message. The slices stand on two branches: H12a at `811a3015`, H10 at `5e8378fe`. `npm run build:shared` after each switch.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| Contract repair (round 2) | a1255c39..67f35029 | status of F-T-051-61 to 65; new 66 to 70 | `data/t051-h10-0b-opus-r2.json` |
| H12a | a1255c39..811a3015 (with the plain merge of 67f35029) | F-T-051-71 to 80 | `data/t051-h12a-opus-r1.json` |
| H10 | fa3b50b8..5e8378fe (with the plain merge of a1255c39) | F-T-051-81 to 100 | `data/t051-h10-opus-r1.json` |

**Look hardest at**
1. **H10, the way in:** can a phone get in without a valid unused code, or two with one; can a code be lost by a failed registration, a lost reply, a double send, a restart, a crash? The builder names one doubt: after a wait the expiry may not be judged again (try it). A living, suspended, banned, closed account on the phone; the question of T-048 with and without a code. `INVITATION_REQUIRED` unsaid in staging and production: no way to an open gate, whatever starts the server?
2. **What the answers give away:** the same reply byte for byte, and the same time as far as it can be measured, for missing, malformed, unknown, used and expired codes; nothing about whether a handle or a phone exists. Codes and hashes in logs, errors, statements.
3. **Holding testers out:** what can a stranger without a code do to the shared limits, the slots, the connections, a row lock? What is new through this slice, what was there before?
4. **Locks and races** beside a replacement, `closeAccount`, the retention job; order; the scan.
5. **Migration 036** on a filled database, beside the older server; going back.
6. **H12a:** the list against every route and against the contract, both ways: is anything refused that a person needs for protection, is anything open that begins something new? Reads that write (warming up a friendship): harmless? The hook stands before sign-in, database and limits; HEAD and OPTIONS, a doubled or folded header, unknown versions of the API, the WebSocket, health and readiness, the webhook server.
7. **The contract:** is every sentence now true for both servers and for the app at `ac9dcc2f`?
8. **Both together:** a trial merge of the two branches in your scratch folder: which conflicts, and does "too old" come before "code needed" sensibly?
9. Do the tests hold it? Faults of your own, `--fsModuleCache=false`; prove that each has loaded.

**Checks:** the slices' tests, `auth/**`, config, logging, migrations, lock scans, shared, typecheck, lint. No full run (clean: H10 2718; H12a 2691 before its fix). `--maxWorkers=3 --testTimeout=15000 --hookTimeout=30000`; one other agent runs server tests.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no `xargs`, no variable in a redirect, no `rm`/`mv`. One test run at a time, at most 24 load threads and never beside a test run. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t051-h10-opus-r1/` at the ROOT of your folder; leave it until I write that my copy is made (caches in `cache/`, copies of source in `copies/`). Databases and schemas that you make carry your own prefix and are dropped by you, by full name. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Write each file as soon as its slice is done, in the form of `data/reviews/t052-e2-opus-r1.json`. Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
