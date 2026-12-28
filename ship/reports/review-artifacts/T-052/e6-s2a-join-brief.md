# Short look: T-052 S2a joined with main (pull request #228)

You are a fresh reviewer; you did not write this. This is a look at a JOIN, not a new review of the slice.

**Head:** `650eccd536e7725d7b705b95be324909e65937c2`, a merge commit made by the orchestrator. Its parents: `4a271561ee249080401f25be70235ce1a3e04e5a` (S2a, PASS by Opus T-052.96 and Astra T-052.102 at exactly that head) and main `f1f005c1dbd25db27e29887bc7011c22f18bccbc`. **Base of the change:** main `f1f005c1`.

**Why a join:** S2a stands on S1 (`997675bb9a956f23bce69dc1532e12d3e8bf08cb`). Main got S1 as a squash (#224), so `safety/erase/map.ts` had no common ancestor and GitHub showed a conflict. Conflicting parts were taken from S2a (`git merge -X ours`).

## Questions
1. **Is the change the reviewed one?** Compare `git diff 997675bb 4a271561` with `git diff f1f005c1 650eccd5` yourself, file by file. Is anything of S2a lost or anything added? Is anything of main (T1 #222, A1 #223, X1 #221, S1 #224) lost, changed or doubled in the joined tree: `git diff 4a271561 650eccd5` must be exactly what main got since the branch left it.
2. **Do the two sides contradict without a textual conflict?** S2a changes the report route, the staff screen and migration `043`; main brought T1 (`calls/**`, `friends.ts`, an ended friendship answers 404), the body limit and new shapes. Read where they meet: a report of a call in a friendship that has ended, the order of answers in `POST /v1/reports`, the map against all migrations now present, the lock-site list.
3. **Tests on the joined head:** `src/safety/erase/**`, `src/staff/**`, `src/report*`, `src/lock-sites*.test.ts`, `src/t1-*`, `src/app-body-limit.test.ts`, every test whose name holds "migration"; typecheck; lint. One or two planted faults are enough, at the place where the sides meet. GitHub runs the whole suite.

**Not asked:** what the two reviews of S2a and the reviews of the merged slices already decided. Known and open: F-T-052-1260, 1261, 1240.

**Rules:** severity as in `docs/review-protocol.md`; read `PROJECT.md` and `docs/lessons.md` part D. The rules of work in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s1-review-brief.md` from "**Findings:**" on hold, with these ids: Opus F-T-052-1520 to 1524, Astra F-T-052-1525 to 1529. Databases: Opus `yaarian_t052jo_test`, Astra `yaarian_t052ja_test`, and the second one that S1's guard makes beside it (`..._guard_test`); drop both at the end, each with one plain command, program, script and name written out, no variables, no chain (it can take minutes). Scratch `data/t052-join-o/` or `data/t052-join-a/` with `result.json` (head, base, verdict, summary, findings). Leave it until I have copied it. At most 2 test workers.

No read-back needed: this is short. Begin with `git switch --detach 650eccd536e7725d7b705b95be324909e65937c2`.
