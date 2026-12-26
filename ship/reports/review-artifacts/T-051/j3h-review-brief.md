# Review: J3h, the last narrow repair of the server cleaning (T-051). Lock scan and tests

Fresh reviewer, no part in writing it. Read `PROJECT.md`, `docs/review-protocol.md`, `docs/project-map.md`, `docs/lessons.md` Part D, D-269, D-549, D-559 in `ship/decisions.md`. The brief of the builder is `j3h-brief.md` beside this file. The head is in my message; the range is `e25fc88243ed438451cc2ec011ed968c490ff340..head`: one place in `lock-sites.ts` (a test tool that reads our source files), the rest tests. Nothing of the running server changed; check that this is true.

Old results in the main checkout `/home/fraz79/projects/paseo-trial-repo`, read only: `data/reviews/t051-j3g-{o,s}-r2.json`; probes `ship/reports/review-artifacts/T-051/{j3g-o,j3g-s}/`. Your ids: O (Opus) F-T-051-550 to 559, S (Astra) F-T-051-560 to 569. Result: `data/t051-j3h-<O|S>.json` in your folder, form as in `data/reviews/`; `line` one number, `decision` null, status `open`, `fixed`, `regressed`.

**Look at this**
1. The old points 530 = 540 = the rest of 522 and 511; 541; 531; 542; 500; 501; 502; 471: each one fixed, open or regressed, with your own run of the reproduction.
2. The scan: is the rule for `invitations` now at least as strong as at `27c2e354` for every text that is a real statement? Does taking out the comments first hide something that counted before (a `--` inside a quoted value, an unfinished `/*`, a template with `${...}`, an escaped line break)? The real files stay at 69 sites and 0 violations. The other users of the shared helpers read the same as before.
3. The tests with the real program: can one of them fail by chance on a slow or busy machine (count the waits and limits), or pass although nothing was checked? Does every case leave no process, folder, schema or port behind, also when it fails in the middle?
4. Your own faults, a few, one by one, vitest's file cache off, each proven loaded by a mark in a file. The builder's table is a claim.

**Decided, not a finding:** a plain `INSERT` in `auth/small-clean.ts` and the lock words inside a quoted value (D-559). Everything outside the range is `out-of-diff`.

**How it is judged:** this was the last narrow pass (D-269). A BLOCKER or MAJOR goes to the user, so be exact about what breaks and how likely it is; a gap in a test is MINOR unless it makes a point of the brief untrue.

**Rules:** `git switch --detach <head>` in your own folder, `npm run build:shared` in `projects/yaarian`; leave files that lie there. Own test database on 127.0.0.1: O `yaarian_j3ho_test`, S `yaarian_j3hs_test`, dropped by you by its full name; end no connection and no process that is not yours. Touched tests (`src/lock-sites src/index-shutdown src/stop-shutdown src/upgrade.test.ts src/auth/small-clean`), typecheck; no full run, no container. ONE worker; several checks in one script where you can. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch only in `data/j3h-<O|S>/`; leave it, I copy it first.
No read-back: start, and finish with the verdict, one line for each old point and each finding, and what you did not verify.
