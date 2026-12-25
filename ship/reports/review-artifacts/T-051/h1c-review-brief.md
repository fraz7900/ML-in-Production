# Review: T-051 H1c (the small points of H1, H2, H1b), fresh Opus, round 2, a delta review

Yaarian is a friends-first calling app; T-051 packs its server for a rented machine. H1, H2 and H1b passed in round 1 with 8 MINOR points; this slice closes them. You wrote none of it. **Your seat has little left this week: read narrowly, no broad search.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-051/h1-fix-brief.md` (what was asked); `data/reviews/t051-h1-opus-r1.json`, `t051-h2-opus-r1.json`, `t051-h1b-opus-r1.json` (the points); the rubric in `docs/review-protocol.md`; the builder's text `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/data/pr-t051-h1c-body.md` (claims to be checked). Scripts of round 1: `ship/reports/review-artifacts/T-051/h1-h2-opus-r1/`.

**Diff:** `0e56bef7..6094e934`. **Your folder** is in my message: `git switch --detach 6094e934`, `npm run build:shared` in `projects/yaarian`. Status of F-T-051-1, 2, 3, 11, 12, 21, 22, 23; new findings F-T-051-31 to 40.

**Look hardest at**
1. **SIGTERM during the start** (`index.ts`): can the new early handler cut something that the old way would not (a migration, the locks, a half-open listener), run beside the ordinary close, or end a server with code 0 that failed to start? Is a start that hangs still ended? Exit code 0 during the start: does it matter to Docker's restart rules (`unless-stopped`, `on-failure`)?
2. **`/readyz`** asks `SHOW transaction_read_only`: right for a standby and for a database set to read-only, still one round trip, the same limits, still an honest yes?
3. **The empty `dist`:** only that one folder, whatever the working folder, also when it is a link; nothing else can be deleted.
4. **`e2e-built.ts`:** the first error is the one printed; `docker kill` can only ever hit this run's own container. No docker command is run by you.
5. **`check-image.ts`:** each rule has its fault; does a rule now refuse a file that belongs in the image?
6. Two or three faults of your own where you doubt a test, not more.

**Checks:** the touched tests, `test:built` once, typecheck, lint. No full suite (clean: 1930).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. One test run at a time. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t051-h1c-opus-r2/` at the ROOT of your folder; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Result file `data/t051-h1c-opus-r2.json` in the form of round 1. No read-back: start, and finish with the verdict, the status of the old points, new findings in one line each, what you did not verify.
