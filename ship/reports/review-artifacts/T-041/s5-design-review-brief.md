# T-041 S5 (a call ends when it must; a block looks like any other end): fresh check of the design

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Object: `ship/reports/review-artifacts/T-041/t041-s5-design.md` in the main checkout `/home/fraz79/projects/paseo-trial-repo`; its brief `s5-design-brief.md` beside it. The commits that it names are in the local repository (`git show <commit>:<path>`).
- Read: `t041-s3-calls.md`, `t041-s4-rooms.md` (sections that it cites), T-048's design (`ship/reports/review-artifacts/T-048/design.md`, 3.4, 3.5, 4.2, 5); D-250, D-276, D-292, D-302, D-318, D-345, D-346, D-347, D-354, D-357, D-362 in `ship/decisions.md`; `docs/threat-model.md`, `docs/review-protocol.md` (`git show origin/main:<path>`).

## Judge
1. **Can the other person still learn of a block?** Go through a friend's and a practice partner's whole view yourself, before you compare with section 3: every route, event, push, list, reply, status, order and time, ringing and running, on one and on two devices, at once and days later. Is anything missing, or called equal that is not? Are the accepted differences (16 to 22) acceptable?
2. **Is anything untrue to somebody's harm?** `hangup` for a suspension; a ring that reads "declined" although the callee only blocked; what the blocker's own phone and history show; what staff can still find out.
3. **`endLiveCall` (section 4):** order against `expireCall`, two causes at once, the action route that now shares it; does an ordinary hang-up, cancel or decline change in any way?
4. **The loop:** what it ends wrongly or not at all; the second look after the last wait; one held row; many calls; the maintenance pool with three connections and the other loops beside it.
5. **Locks (section 5):** the claimed absence of a circle; the savepoint with `lock_timeout` in the block (what the person sees at 503, and that the second try completes); `talk_requests` before the call everywhere.
6. **T-048:** is anything of its revision 3 broken or forgotten?
7. **Tests and slices:** would the twin test find each difference of section 3? Sizes, order, what the brief of S5a must say so that a builder does not guess.

## Rules
- Severity as in `docs/review-protocol.md`, applied to a design: BLOCKER and MAJOR need a named rule or a named harm AND a sequence of steps. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs F-T-041-981 to F-T-041-1000. For each finding the sentence that would settle it.
- Design review only: no code, no change to a tracked file, no commit, push, fetch or install. SQL and races only in a schema of your own on the project's Postgres, which you drop. Write only into your folder's git-ignored `data/`. Commands as in D-331 (no heredoc, no variable in a redirect, no `rm`). Nothing about this project goes to an outside service.
- Result: `data/t041-s5-design-opus-r1.json` (`{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`) and a short message: may S5a to S5d start, the findings, what you did not verify.
