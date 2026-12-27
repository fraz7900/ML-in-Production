# Replay: review of T-052 F6f at b5934c49

From the root of the worktree. PostgreSQL on 127.0.0.1; the tests make `yaarian_f6fo_test` themselves.

1. `git archive --format=tar --output=data/f6f-o/head.tar b5934c493ae7d73b30f855bf5b09ca47450214b9 projects/yaarian`, then `tar -xf` into the new folders `a` to `f` here.
2. `node data/f6f-o/link.mjs a b c d e f` links the installed packages; `@yaarian/*` points into the copy itself.
3. `npm run build:shared` in `projects/yaarian` of each copy. In `d` instead `npm run build -w @yaarian/backend`: that is the older, good build.

| Question | Run | Result |
|---|---|---|
| Erase tests without a build | `node data/f6f-o/run.mjs a erase-nodist src/safety/erase` | 63 of 63, no `dist` before or after |
| Together with the build test | `node data/f6f-o/run.mjs b ci-order src/safety/erase src/build.test.ts src/staff src/app.test.ts src/auth/invitations.test.ts src/calls-off.test.ts src/lost-connection.test.ts` | 418 of 418 |

**Own faults**, made with the Edit tool in the copies only, file cache off, proof of loading in `marks.log`:

| Copy | Fault | Tests run | Result |
|---|---|---|---|
| `c`, `main.ts` | `symlinkBlind`: paths compared without following links | f6b, f6d, closings, build | only f6b red, at the symlink case (0 instead of 1) |
| `d`, `main.ts` | `oldWords`: usage text changed in the source, older good build in `dist` | build | red |
| `e`, `loop.ts` | `listAsEmpty`: a failing list treated as empty | f6f | red |
| `f`, `main.ts` | `earlyDeath`: throws before its first word, end code 1 | f6b, f6d, closings, build | all four red |

For `c` and `f`: `-t "603, 593|751:|real process|prints usage and exits"`. Output in `fault-<name>.log`.

**End.** `projects/yaarian/node_modules/.bin/tsx data/f6f-o/drop.mts` drops `yaarian_f6fo_test` by its full name (done, 0 left).
