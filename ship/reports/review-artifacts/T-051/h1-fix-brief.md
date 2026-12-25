# T-051 H1c: the small points of the review of H1, H2 and H1b

All three slices passed (`data/reviews/t051-h1-opus-r1.json`, `t051-h2-opus-r1.json`, `t051-h1b-opus-r1.json` in the main checkout: read them, each finding has its proposed repair). Scripts of the reviewer: `ship/reports/review-artifacts/T-051/h1-h2-opus-r1/`. This pass closes the MINOR points before the second reviewer looks.

**Branch:** `agent/T-051-h1c-points` from `0e56bef7`. For each point that can be tested: the red test first.

1. **11, a database that only reads is not ready.** The one look asks for `transaction_read_only` too; `on` counts as not ready. Still one round trip, the same limits.
2. **12, tests:** a forwarder case that swallows the open connections and lets new ones through (503 once, then 200 again); a look at `/readyz` before the SIGTERM in `build.test.ts`, with the limit that is there. The reviewer's faults `noTimeouts` and `poolNeverClosed` turn them red.
3. **21, SIGTERM while the server starts:** a handler from the first line of `index.ts` on, so that a stop during the start ends the process soon, also as process 1. After the start, closing is as today, once. No migration is cut in a way that today's end of a process would not also do; if you find one, stop and show me. Test with the built server as an ordinary process and, if it works without new rights, as process 1 of its own process space, as the reviewer did.
4. **1, a build begins with an empty `dist`** (only that folder of the backend, by its fixed path, with node's own file functions inside the build script).
5. **2 and 22, `e2e-built.ts`:** the first error stays the one that is printed; with an image, the run ends its own container by its own name, never another one. No docker command is run in this slice; the part for the image is shown by a stand-in for the command.
6. **3:** the space in the `test:e2e` line is back, so that the line is unchanged against `main`.
7. **23, `check-image.ts`:** names that begin with `.env` or end in `.env`, `.pem`, `.npmrc`, and the packages `typescript`, `vitest`, `esbuild` are refused; one deliberate fault for EVERY rule, the three missing ones too.

At most about 250 lines; past 350 stop with the cut. No package, no lockfile, no change in `packages/shared` or `auth/**`. No docker command at all (D-490 is open).
Checks: the touched tests, `test:built`, typecheck, lint, `check.sh`, then the full backend suite once when no other runs (`pgrep -af "maxWorkers=3"`): `npm test -w @yaarian/backend -- --maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`.
Commands: files with your write or edit tool; no heredoc, no `sed`, no `awk`, no variable in a redirect, no `rm`/`mv`, never `npx`; short single steps. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of your folder, cleaned at the end with `agent-scratch-clean` (dry run first); files of others stay. No fetch, no install, no pull request. Commit and push every step (ordinary push; commits end with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`). Nobody pushes to `main`, force-pushes or deletes a branch. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details.
Text `data/pr-t051-h1c-body.md` (each finding with its test and fault; results; limits; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`).
Finish with: head, lines, each point with its test, results, what you are not sure of.
