# Review: T-051 H1, H2, H1b (a backend that can be shipped, an honest "ready?"), fresh Opus, round 1

Yaarian's backend ran only through `tsx` on a developer's computer. H1 gives it a real build that starts with `node` alone; H2 gives `/readyz`, which says yes only when Postgres and Redis answer and the migrations are done; H1b is an unbuilt `Dockerfile` with a check of what an image may contain. From main (`fdbfc5f8`), to go to main on their own. Nothing is deployed. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian", "Dependencies"), `docs/threat-model.md`; `ship/reports/review-artifacts/T-051/`: `h1-h2-brief.md`, `h1-h2-handover.md` (the orchestrator's answers), the texts `pr-t051-h1-body.md`, `-h2-body.md`, `-h1b-body.md` (claims to be checked); D-489, D-490 in `ship/decisions.md`.

**Your folder** is in my message: `git switch --detach 0e56bef7`, `npm run build:shared` in `projects/yaarian` (this head has the older lockfile of main: if `npm ci` would be needed, stop and tell me).

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| H1 build | fdbfc5f8..7ba06cf0 | F-T-051-1 to 10 | `data/t051-h1-opus-r1.json` |
| H2 `/readyz` | 7ba06cf0..fa27d004 | F-T-051-11 to 20 | `data/t051-h2-opus-r1.json` |
| H1b image files, content check | fa27d004..0e56bef7 | F-T-051-21 to 30 | `data/t051-h1b-opus-r1.json` |

**Look at**
1. **H1:** is the built server the same server: every file read at run time found from any folder, the same settings refused, the same order at start and stop, error output without a secret or a path that tells something; does the build leave anything behind that a later build would mix in; is `tsx` really not needed? Are the pinned rules of `PROJECT.md` kept (no new package, lockfile untouched)?
2. **H2:** what does it say while the server starts, while migrations run, while the database is slow, gone, back, read-only, full of connections; Redis the same; can a look pile up, hold a connection for ever, or take one from people; can somebody outside learn or flood something by it (it must never be passed on by the front door: is that said where it is needed)?
3. **H1b, by reading** (nothing may be pulled, built or started with Docker): would the image build and start; not root, no secret, no `.git`, only runtime packages; SIGTERM reaches the server; the digest is the one of the tag; the content check refuses what it must and nothing else.
4. The unsteady clean-up in `build.test.ts` got 60 s: the cause, or a plaster?
5. The coming practice trunk (`650adb59`, `054c3a05`) changes the same server: does anything here break when they meet (a trial merge, read only)?
6. A few faults of your own, with `--fsModuleCache=false` and an own plugin name for each.

**Checks:** the new tests, `config`, `app`, start and stop tests, typecheck, lint. No full suite (clean at `3ad571c5`, one README sentence before the head).
**Commands:** short plain ones, one step each; **no `docker` command**; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t051-h1-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made. No tracked file is changed; no fetch, install, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal, cost or device details in result files.
Form of the result files as `data/reviews/t041-s6f-opus-r1.json` in the main checkout (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Write each file as soon as its slice is done. Do not stop for a read-back: start, and finish with a verdict for each slice, findings in one line each, your answers to 1 to 6, what you did not verify.
