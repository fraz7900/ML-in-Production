# T-041 S5g: bring the two server lines together, and the small points that belong to the joining

Yaarian is a friends-first calling app; calls and practice calls are switched off. Two lines of finished server work exist side by side: **A** = `f96cd1d4` (everything joined on 2026-12-23, with accounts that are closed (T-048) and the last S5c3 slices) and **B** = `agent/group-p2` `5406ee07` (the two groups that go to `main` first: P1 and P2, with the final S5c1 and S5c2). All later work (asking somebody for a practice call, S6) must stand on both.

**Branch:** new `agent/T-041-s5g-joined-trunk` from `f96cd1d4`; merge `5406ee07` (ordinary merge). Your folder: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus` (its name is old; clean, detached). `npm run build:shared` in `projects/yaarian` after each switch.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/ci/group-p2-brief.md`, `pr-group-p2-body.md`, `restack-rehearsal.md` (R1, "Silent contradictions"), `ship/reports/review-artifacts/T-041/pr-t041-s5c2-body.md`, `-s5c3c-`, `-s5c3d-`, `-s5c3e-`, `-s5c3f-body.md`, `t041-s5-design.md`; the findings named below in `data/reviews/` (`group-p2-opus-r1.json`, `group-p2-astra-r1.json`, `t041-s5c2-astra-r2.json`, `t041-s5c2-opus-r2.json`, `t041-s5c3cf-astra-r1.json`, `t041-s5c3f-opus-r1.json`).

## 1. The merge (first commit)
Three files conflict: `README.md` (backend), `calls-end-races.test.ts`, `calls-held-row.test.ts`. Both sides' behaviour and tests stay. In the README keep the line "A held call row costs …" of A and P2's corrected sentences about when a block waits. List each choice with both sides. Look for what Git does not show: a test of one line that expects what the other changed (as the race test did in P2), a comment that has become untrue, `calls-must-end.test.ts` beside migration 029 (R1: is A's repair still whole?).

## 2. The small points (second commit), about 180 lines with tests
1. **1661** (`rooms/media.ts`): if a removal ran out of its time (`HeldTooLong`), the pause is kept even when signing the next request fails: rethrow it before signing again; no attempt is counted.
2. **1741, 1742, 1761:** `calls-held-row.test.ts`: the case behind S5b first waits for the rings to go out (12 s become 0.5 s). `calls-end-twin.test.ts`: the two cases "a ring that runs out as … blocks" no longer pass only because the 3-second loop touches the row: a barrier that knows WHO waits, or an order that holds with the loop switched off.
3. **1641:** the case "signing is 600 ms late" with answers of 1.1 s, so that it proves something with the 3.5 s limit.
4. **1743, 1744, 1745, 1763, 1723:** comments and README: the block during a ring; who draws on the maintenance pool (count again in the joined server; if more than its size can want it, say what then happens, change no size); "the loop ends the call" only for a skipped row.
5. **1521, 1721, 1722** (`lock-sites.ts`): only what costs a line or two; otherwise name the form as a known limit in the comment.
6. **1522** (`test-call-ends.ts`): the time is measured for the request that answers 503, not for both together.
7. **README numbers** of S5c3c (5.7 s and 11.4 s: how long a block waits): measure them again on the joined server, with the measurement as a small script in your scratch and its output in the text.

No other change of behaviour. Past 260 lines (without the merge) tell me at that moment. CRITICAL area (`calls/**`, `rooms/**`).

## Checks
While you build: the touched files, all lock scans. At the end once, all: full backend suite (`npm test -w @yaarian/backend -- --maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`, 9 to 10 minutes: give it 20), shared tests, full mobile suite, typecheck, lint, `npm run test:e2e`, `bash scripts/check.sh`. Never two backend suites at once: first `pgrep -af "maxWorkers=3"` and `pgrep -af "phone-call-test.ts"` (the user may be testing with two real phones: then nothing heavy starts; the folders `t-039-201-review-opus` and `t-039-s4-3-computer` are never touched). A deliberate fault for 1661, 1741, 1742 and 1641 turns a test red (`--fsModuleCache=false`).

## Commands
Files with your write or edit tool and full paths, no `sed`; short plain commands, independent ones side by side; no heredoc, no variable in a redirect, no `rm` or `mv`; tools only from `node_modules/.bin`, never `npx`. A blocked command is reported with its code; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of your folder, cleaned at the end with `agent-scratch-clean`; the files of others in `data/` stay as they are. No fetch, no install, no container, no pull request. Push after the merge and at the end (ordinary push); nobody pushes to `main`, force-pushes or deletes a branch.
Text `data/pr-t041-s5g-body.md` (what joins, each conflict, each point with its test, results, limits; no results of reviews; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`).
Finish with: head, lines without the merge, the choices in the conflicts, each point with its test, results with times, surprises.
