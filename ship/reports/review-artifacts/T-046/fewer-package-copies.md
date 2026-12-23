# Fewer copies of the installed packages

Design note, read only, for the question in `docs/offload.md` section 12. Measured 2026-12-23, 02:50 to 03:00 EST, in throwaway copies of `projects/yaarian` at the commit of this branch.
**Not writing a copy is worth more than deleting one later:** my test copies (6.6 GiB) made the WSL disk file grow by 6.2 GiB although about 47 GiB was free inside, and deleting them did not shrink it.
Fixed: npm and the reviewed `package-lock.json` stay (D-101), no new package manager, the install guards of `PROJECT.md` stay, reviewers get exactly what the lockfile says.

## 1. Facts
- **181 of 554 worktrees hold packages: 151.5 GiB.** All 181 use the same version of the lockfile.
- 135 of them are review worktrees (112 GiB), 46 are for implementation or design (39 GiB). Nearly all were made from Dec 19 to 23, so this is "a week like the last one".
- **An install is cheap to repeat:** `npm ci --ignore-scripts --offline` took **9.6 seconds** and wrote 863 MiB. The local npm cache (2.2 GiB) has everything. Keeping an install saves 10 seconds.
- Of 100 app changes merged to `main` since Dec 17, **65 touched only the backend**, 24 only the app, 11 a mix.
- Most review installs started within 2 hours: 13 for Astra and 13 for Opus. So about 26 folders would have been enough at the busiest moment.

**Did the real tools work?** Full app: build of `packages/shared`, `tsc` in all three workspaces, Vitest in `shared` (364 tests), jest-expo (117 suites, 1,560 tests), a Metro bundle for Android (1,029 modules).

| Way | New disk space per folder | Time | `tsc` | Vitest | jest-expo | Metro |
|---|---|---|---|---|---|---|
| Ordinary `npm ci` | 863 MiB | 9.6 s | yes | yes | yes | yes |
| Hard-linked copy | 51 MiB | 2.2 s | yes | yes | yes | yes |
| Link to one shared folder | 0 | 0 | **no** | shared only | **no** | **no** |
| Read-only mount (`bwrap`) | 0 | 0 | yes | yes | yes | yes |
| Backend workspaces only | 201 MiB | 1.9 s | shared, backend | yes | not installed | not installed |
| App workspaces only | 838 MiB | 9.6 s | shared, app | yes | not run | not run |

The backend's own tests need Postgres and were not run in any of them.

## 2. The options

### 1. Reuse worktrees for reviews
- **One per pull request and reviewer kind:** 131 of the 418 review worktrees would never have existed (counted by folder names). That saves only 27.5 of 112 GiB, because most reviews are first rounds.
- **A fixed set of review folders, about 26, used for any pull request:** about 390 of the 418 would never have existed. It holds 22 GiB once and then **does not grow**: about 90 GiB saved in such a week.
- **What can go wrong:**
  - *Two agents in one folder.* The orchestrator gives out folders and keeps the list. An agent that finds a process or an open agent there stops.
  - *Something is left from the last review.* Tested: `npm ci` removed both an edited package file and an added one, so the packages are exact again. **A stale file in `packages/shared/dist` survived `npm ci` and the
    build**, so code that imports a deleted module could still pass. Notes in `data/` survive too, and could influence a reviewer who should be fresh.
  - *Evidence is lost.* Reproductions already belong in `ship/reports/review-artifacts/`, not in the worktree.
- **How one notices:** the start check below lists every ignored file. Checks on GitHub start from an empty folder, but they stand still at the moment (D-308).
- **Work:** no tool; one paragraph in the review brief. **For agents:** they start in an existing folder and always run `npm ci`.

### 2. Hard-linked copies of one checked install
- **Saves** about 142 of 151 GiB on paper.
- **What can go wrong:**
  - **A write into a package changes it for everyone.** Tested: one line added in a copy appeared in the master and so in every copy. The lockfile and npm's record still look right. Only a hash of all files shows it.
  - Read-only files stop an ordinary write (tested), and all tools still work. But the same Linux user can switch that off with `chmod`, and then the write goes through to all.
  - New files stay private (tested): Vitest's caches appeared only in the copy. The master must never be used for tests, or its cache files are shared too.
  - `npm ci` over a copy is safe for the master, but it **undoes the saving without a word**: 0 shared files were left. Agents run it by habit.
  - Every new link changes the `ctime` of all 75,267 files. **The date check of T-046 and of the quick relief would refuse every such folder.**
- Workspace links are relative and lead to the copy's own `packages/shared` (tested). Copy-on-write copies would remove the danger, but this file system does not support them (tested).
- **Work:** a script with tests and two reviews, a new check instead of the dates, a rule against `npm ci`. **For agents:** another install command.

### 3. One shared folder
- **As a link: no.** `node_modules/@yaarian/shared` is a relative link, so it is looked up beside the shared folder and is missing there: `tsc`, jest-expo and Metro all fail. Worse, if someone put a
  `packages/shared` there to repair it, every review would test **that** copy instead of the reviewed code and could pass. Vitest also wrote its cache into the shared folder.
- **As a read-only mount: it works.** Every tool passed, the workspace link was right, and a write was refused. It saves almost all of the 151 GiB.
- **What can go wrong:** the mount exists only for the command started through `bwrap`. An agent that forgets it sees an empty folder and runs `npm ci`. Codex agents already run in a sandbox of their own; whether a mount
  works inside it is not tested. The same user can still write to the shared folder directly.
- **Work:** a wrapper with tests, and every brief, script and gate must use it. **For agents:** each command changes.

### 4. Remove packages when the work is finished
- **Saves** nearly everything that is not in use: after such a week about 20 GiB would be left (24 worktrees with an open pull request), so about 130 GiB.
- **The simplest form is not T-046.** Agents already must clean their own scratch at the end with `agent-scratch-clean`, which only touches ignored, untracked paths in the agent's own worktree. It would also accept
  `projects/yaarian/node_modules` and the ones in the workspaces.
- **What can go wrong:** another agent still uses the folder (its tests fail at once; 10 seconds repair it); a hand-made change in a package is lost (a reviewer should have none; the date check finds it); an agent is stopped
  before it cleans. That last one shows in the free space and in the list of S1, and a list like the quick relief catches it.
- **Work:** a small change to the user's own tool, with tests, and one line in `PROJECT.md`. **It needs one yes from the user for the rule**, because agents may not approve deletions today.
  `npm ci` itself already empties `node_modules` before every install, so this is not a new kind of deletion.

### 5. Install only what the review needs
- `npm ci --ignore-scripts --offline -w @yaarian/shared -w @yaarian/backend --include-workspace-root` gives **201 MiB in 1.9 seconds**. All 287 packages have the same version and integrity as in the full install.
  Build, both type checks, the shared tests and `eslint .` pass.
- **Saves** about 660 MiB for each backend-only review or task: with 65% of the changes about 75 of 151 GiB. For the app it saves almost nothing (838 MiB).
- **What can go wrong:** a change in `packages/shared` can break the app, and a backend-only install does not show it. So it is allowed only if the pull request changes nothing outside `services/backend`. One notices at once if it
  was the wrong choice: `npm run typecheck` and `npm run test:m1` cover all workspaces and fail for the app, so the brief must name the backend commands. **Work:** one line in the brief.
- `--omit=dev` is no help: the tests, `tsc` and `eslint` are the dev packages.

## 3. Recommendation: a fixed set of review folders

**Use option 1 with a fixed set.** It removes the largest part of the growth, needs no tool, no deletion and no approval, and after `npm ci` each reviewer has exactly the lockfile's packages, whatever happened before.
Options 2 and 3 save more on paper, but one gives every agent a way to change everybody's packages unseen, and the other changes every command. Ten seconds of `npm ci` are not worth that.

| Step | Growth in a week like the last one (estimate) |
|---|---|
| Today | about 150 GiB |
| + fixed review folders | about 40 GiB |
| + backend-only installs where allowed (option 5) | about 20 GiB |
| + own packages removed at the end of a task (option 4, needs the user's yes) | about 5 GiB |

**First step, today, without any deletion:** make no new review worktree. Choose finished review worktrees that already hold packages and are **not** on the quick-relief lists, up to about 26, and give each to one reviewer at a time.
The reviewer's first commands, before reading anything:
1. `git status --porcelain --ignored`. Only `node_modules`, `dist` and tool caches may be listed. Otherwise stop and tell the orchestrator.
2. `git switch --detach <head of the pull request>`; `git rev-parse HEAD` goes into the review record.
3. In `projects/yaarian`: `npm ci --ignore-scripts --offline` (without `--offline` if a package is missing), or the backend form above.
4. `npm run build:shared`, then compare the names in `packages/shared/dist` with those in `src`. A file without a source is stale: stop and report it.

At the end the reviewer saves the evidence and clears `data/` and `.review-scratch` with `agent-scratch-clean`, as `PROJECT.md` already demands.

**Question for the user:** may an agent remove the `node_modules` of its **own** worktree when its task is finished, through `agent-scratch-clean`? (a) **Recommended: yes, once for the rule.** They come back in 10 seconds.
(b) No, only by lists like the quick relief.

## 4. What this means for T-046
- **S1 (the list): yes.** It shows what is left over, and its check for `node_modules` is written and tested.
- **S2 to S4 (pack, verify, delete): not now.** All worktrees together hold 17 GiB without packages, a tenth of the space. Six more reviewed slices (with S3 and S5) and code that deletes are too much for that today.
- **Look again** when S1 shows more than 50 GiB without packages. The user's wish from D-303 stays open until then: the cold rest does not move to Drive by itself. **That is the user's decision, not ours.**

## 5. Not verified
- The growth table is arithmetic from one busy week; that 26 folders are enough rests on start times, not on how long reviews ran.
- Moving a used folder to another commit was not rehearsed: dcg blocked my test (`core.git:checkout-ref-discard`). The effect of `npm ci` and the stale `dist` file were tested without git.
- `bwrap` inside a Codex sandbox; the backend tests with Postgres; native Android builds; an install when the npm cache is empty.
