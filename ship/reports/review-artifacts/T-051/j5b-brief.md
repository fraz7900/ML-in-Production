# J5b: the staff command comes into the joined server (T-051, T-053, T-055), a joining, nothing new

**Part of:** the first small outside test (`docs/project-map.md`). The second joining, on top of J5a, by the same builder. After it the server side is reviewed once at this head, and the independent test F7 is written on it. The app comes in last.
**Start:** the final J5a head, once I have read it and said go. Then `git merge --no-ff aff002ca572fce5f6dc29f2fa9e55d3982492585` (staff command K3p, both reviews PASS) on a new branch `agent/T-051-j5b-with-staff`.
**Text conflicts:** none expected by `git merge-tree` at `e13b55f1` and at `b5934c49`; if there is one, both sides stay, and you name it.

**Look for what git cannot see**
| Where | What must be true |
|---|---|
| `src/staff/**` | The merged files equal `aff002ca` wherever J5a has no newer change of its own; list every staff file that differs from `aff002ca` and why. Never an older staff file silently kept: 840, 841, 790, 780 must stay repaired. |
| Lock scan | Green over the new staff files. The narrow `account_erasures` shape of J5a is enough; if it is not, stop and tell me. |
| Migrations | One order, no number twice, no table made twice; the tests that count them. |
| Contract | `packages/shared/**` is the server side's (`4967cfd0` is in it); the staff side brings no change of its own there. Do not edit it. |
| Staff command and the erasing job | A decision on an account that has been erased or is being erased says what the staff brief says; the staff command never waits on the erase loop's locks longer than on any other. Read it, and say where you looked. |
| Logs, `check-image`, `build` | The built server contains the staff command and the erase command, each once. |

**Do not touch:** the behaviour of either side, `packages/shared/**`, any assertion of an older test except a list or a count that the joining makes longer (name each one). A red test that shows a real contradiction: stop, with your proposal in two lines.

**Proof:** the whole server suite with the staff tests on a CLEAN copy without `services/backend/dist` (four shards, own databases), typecheck, lint, the build. One new test in `src/j5a-together.test.ts` or beside it only if the reading above finds a place that no test covers.
**Rules:** as in `j5a-brief.md`; scratch `data/j5b/`, databases `yaarian_j5b_{a,b,c,d}_test`; leave the scratch until I copied it. Push only your own branch by name.
