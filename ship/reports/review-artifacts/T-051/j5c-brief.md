# J5c: main and the app come into the joined tree (T-048, T-051 to T-055), a joining, nothing new

**Part of:** the first small outside test (`docs/project-map.md`). The third and last joining, by the same builder. After it: one full run, one review by Opus and Astra of the joined head, the independent test F7, then the pull request the user merges.
**Start:** the final J5b head, after my go; new branch `agent/T-051-j5c-all`. The app head is `c137fb0e867eb73ab593b3354cd0a8880493c350` (F5h); do step 4 only after I say its second review has passed.

**Why main is not just merged.** Group P2 went to main as a squash (`fdbfc5f8`), so git does not know that we already hold it and reports about 40 false conflicts. Checked by me: P2's reviewed head `5406ee07` is an ancestor of our tree, and `git diff acbbdab6 fdbfc5f8` is empty. So:

| Step | Command | What must be true after it (check it, write the output down) |
|---|---|---|
| 1 | `git merge --no-ff acbbdab6` | No conflict; the tree is unchanged: `git diff HEAD^1 HEAD` is empty |
| 2 | first `git diff --quiet acbbdab6 fdbfc5f8` (must be 0), then `git merge -s ours --no-ff fdbfc5f8` | The tree is unchanged. The message says why: its content is exactly `acbbdab6`, which step 1 merged. If the first command is not 0: STOP |
| 3 | `git merge --no-ff 5327c9ca7263bcb29bbaa4c9c1f5277793e410fe` (main) | Exactly three files change: `PROJECT.md`, `docs/threat-model.md`, `infra/docker-compose.yml`, as in `git diff fdbfc5f8 origin/main` |
| 4 | `git merge --no-ff c137fb0e867eb73ab593b3354cd0a8880493c350` | No conflict expected; `apps/mobile/**` equals `c137fb0e` and `services/backend/**` equals the J5b head, or you name each file that differs and why |

`-s ours` is allowed ONLY in step 2 and only with that proof. A text conflict anywhere: stop and tell me the files.

**Then:** `packages/shared/**` equals `4967cfd0` or the newer side, name it; the whole app suite (two shards), typecheck, lint, the build of server and app as the CI does it, `bash scripts/check.sh` if it runs without the network. The server suite is NOT repeated if `services/backend/**` and `packages/shared/**` are identical to the J5b head (say so with the two empty diffs).
**Do not touch:** any file by hand. A red test: stop, with your proposal in two lines.
**Rules:** as in `j5a-brief.md`; scratch `data/j5c/`; leave it until I copied it. The two untracked mobile files in this folder are not yours: if `EraseFailedScreen.tsx` stands in the way of the app merge, stop and ask, never delete or move it. Push only your own branch by name.
