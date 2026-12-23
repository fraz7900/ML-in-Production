# Restack rehearsal, 2026-12-23 (local branch `rehearsal/2026-12-23` at `935a706c`, from `50b8f35e`; nothing pushed)

## Result
All slices merge. 8 conflicts, all solved. **P1, P2 and P3 are each green by themselves. P4 is red in 3 backend tests**, one
clash between slices with a tested patch (R1). The user chose Version B (D-421); no merge or push is approved yet.

## The cut points, each checked out detached and run alone
| | P1 `2e68b772` (after S4d) | P2 `a784310e` (after S5d) | P3 `51d3849c` (after T-033 S3f) |
|---|---|---|---|
| **Result** | **green** | **green** | **green** |
| Backend suite | 1791 passed, 10 skipped, 7 min 30 s | 1888 passed, 10 skipped, 7 min 57 s | left out (see below) |
| Shared tests | 364 | 364 | 364 |
| typecheck, lint | pass | pass | pass |
| `check.sh` (offline) | 152 passed, 1 skipped | same | same |
| `test:e2e` | 8 tests, 23 checks | 8 tests, 23 checks | 8 tests, 23 checks |
| Mobile suite | 1611 passed, 10 todo | 1630 passed, 10 todo | 2093 passed, 10 todo |
| All steps together | 8 min 32 s | 9 min 6 s | 1 min |

- P3 changes only `apps/mobile` (nothing in `services`, `packages`, `scripts`, `infra`), and no backend source or test reads
  it, so its backend is byte for byte P2's. Its other steps ran.
- `e2e-consent-call.ts`: at P1 a block's token refusal reads `not_friends`, as S4d's server answers; at P2 and P3 it reads
  `not_accepted`, with `4ac1c91e` in them (it is not in P1). No test timed out; no lockfile differs, so no `npm ci`.
- The mobile warning "a worker process has failed to exit gracefully" first appears at P3 (not at P1 or P2; one run each).

## Full runs on the final state (one after the other)
| Run | Took | Result |
|---|---|---|
| Backend suite (`--maxWorkers=3`, timeouts 15 s) | 8 min 21 s | 2029 passed, **3 failed**, 10 skipped (2042); files 160/1/1 |
| Shared tests | 1 s | 368 passed |
| `UV_OFFLINE=1 bash scripts/check.sh` (Python 3.13) | 16 s | pytest 83 passed, 1 skipped, plus 69 passed; lint, types, hooks pass |
| `npm run test:e2e` | 18 s | 8 tests and 23 PASS checks |
| Mobile suite | 20 s | 2179 passed, 10 todo (2189), 160 suites |

**Total: 4760 tests in these runs: 4736 passed, 3 failed, 11 skipped, 10 todo; plus the 23 e2e checks.** No test timed out,
none was repeated. Two other agents ran single-file tests beside the backend suite.

## R1: S5c1's tests against T-048's migration 029 (a clash between slices; NOT corrected)
`calls-must-end.test.ts` writes `status = 'closed'` with a bare `UPDATE`. S5c1 was written before 029 and drops only
`accounts_status_check`; 029 adds `accounts_closed_check` (closed needs `closed_at` and `line_id`, and no install id).
- Smallest reproduction, from `services/backend`: `npx vitest run src/calls-must-end.test.ts -t "closed"` gives 3 failed.
- Product code is fine: with the patch below, all 30 tests of the file pass (then put back; full suite not rerun with it).
- **Repair in P4**, which brings 029: the columns do not exist when S5c1 lands. Not a critical path.
- The group checks missed it: group 5 ran only the files T-048 touched.

The patch (also in `data/restack-rehearsal-r1.patch`; `git apply --check` passes on `935a706c`). In
`services/backend/src/calls-must-end.test.ts`, delete these two lines of `beforeAll`:
```ts
    // `closed` comes with T-048 (S3a). Until then this test's own database drops the check, so that the word can be stored.
    await suite.pool.query("ALTER TABLE accounts DROP CONSTRAINT accounts_status_check");
```
and replace the one-line helper `const status = ...` with:
```ts
  // A closed account also has its time and line, and no install id (migration 029).
  const status = (who: Person, word: string) => suite.pool.query(`UPDATE accounts SET status = $2::text,
    closed_at = CASE WHEN $2::text = 'closed' THEN clock_timestamp() END,
    line_id = CASE WHEN $2::text = 'closed' THEN gen_random_uuid() ELSE line_id END,
    install_hash = CASE WHEN $2::text = 'closed' THEN NULL ELSE install_hash END WHERE id = $1`, [who.accountId, word]);
```

## Slices (all merged in this order)
| Slices | Merge commits | Conflicts | Group check (typecheck and lint each time) |
|---|---|---|---|
| T-047 S1 `6923a63b`, S2 `097613cf`, S3 `3dd5dbea` | `12b04aea 153f5bf9 06fd7484` | none | 113 tests |
| #197 `d5ca893a`, #205 `0e6d2018`, S3c `2dbed28d`, #206 `aa65f224` | `d837b9aa 8ff696d1 72473139 662a6dee` | none | group 2: 413 backend, 273 mobile |
| S4a `6c88caa0`, S4b `b006ea5a`, S4b2 `b2f60d12`, S4e `5c6cf724`, S4c `ec2fb1fe` | `e40596e9 9f0af88a 161c5719 ac4be7fc a970e360` | none | (group 2) |
| S4d `19377682`, then `caa0299e` | `200a7df1 2e68b772` | C1 | (group 2) |
| S5a `dfe0e94d`, S5b `c0be3fae`, S5c1 `c7c03b5d`, S5d `28ba52a5` (`b04c2728` already in) | `f5d8029d dc9a13ca 36151e32 a784310e` | C2, C3 | 486 backend, 330 lock scans, 19 mobile |
| T-033: #200 `825d2610`, S3b `9ff34574`, S3c `0b0bbcef`, S3d `9449668d`, S3e `ef354c3e`, S3f `988083c7` | `6317df99 59bcd7f6 850e4b6c 65bf4354 445f2d5f 51d3849c` | C4, C5 | 1367 mobile |
| T-048: S1+S2 `47455062`, S3a `4dbb3157`, S3b `fa1db22e`, S4 `bba7ef9c`, S4b `ad974aec`, S6 `d1b13879`, S7 `0ad6e3e7` | `647c2153 394aacdf 88a92ae2 dace72af 9973ef42 8c897b8a 3058fce7` | C6, C7, C8 | 177 backend, 394 lock scans, 4 shared |
| T-039: #201 `3e6ac79e`, #203 `15400159`, S4.3c `e334d459`, #204 `75fe23e8`, S4.4a `7c92fdad`, S4.6 `f49fdbd0` | `f5e489c5 478a4553 11270d6f 584c759c f133e6d1 935a706c` | none | 98 script, 160 mobile |

## Conflicts (every hand-changed line is in `data/restack-rehearsal-hand-edits.diff`; nothing else was edited)
- **C1** `logging.ts`, S4d over S4b: both add log codes; S4d still names the older `CallIneligibleReason`. Kept the union
  with `CallRefusalReason` (a superset). Sure: high.
- **C2** `app.ts`, `logging.ts`, S5a: built on the OLD S4d `34f9a1d9`, so it repeats the loop-stop hook at the old place,
  below where new S4d has it (F-T-041-862, 1082). Dropped the old block; S5a's ring sweep stays. Sure: high.
- **C3** `app.ts`, `logging.ts`, S5c1: a second `preClose` hook above `registerEvents`. Kept both, S4d's first. Each only
  starts its loop's `close()`, so both stop before `delivery.ts`'s hook can wait; `onClose` awaits both. Sure: high.
- **C4** `apps/mobile/docs/call-lifecycle.md`, S3d over S4e, **meaning differs**: kept S4e's "every 403 reads The call
  ended" (matches `tokenProvider.ts`) and S3d's "only OUR server's 401 destroys the scope". Sure: high.
- **C5** `SignedInApp.tsx`, `ui/CallLayer.tsx`, S3e over S5d. Kept S5d's fixed `key="calls"` and kept peer name, and S3e's
  notice box and safety outbox (it replaces S5d's `blockFailure` state). S5d's early `return null` had to go, or the box
  would vanish with no call on screen. **Judgement call:** the safety panel and outbox now get the kept name.
  Sure: high for the layout, medium for the name.
- **C6** `lock-sites.ts` and its test, S3b over S3a: **S3b and all later T-048 slices are built on an OLD S3a** (they lack
  `71da24b0`, `4dbb3157`, `401f5410`). S3a's scan is stricter. Kept it with its four extra cases; S3b's pass. Sure: high.
- **C7** `lock-sites.ts`, S4b: same cause. Its extra exemption for `lockAccountForStatus` is not needed (the key is written
  `(0, lock_seq)`). Kept S3a's. Sure: high.
- **C8** `services/backend/README.md`, S7: two unrelated passages at one spot. Kept both. Sure: high.

## Silent contradictions (git reported none; read from code, not reproduced)
1. **Maintenance pool of 3.** The `app.ts` comment (S5a) counts pass 1, ring sweep 1, notice jobs 2 = 4. The loops of S4d
   and S5c1 use the same pool, so up to 6 can want it (plus join checks, room sweep). A wait over 2.5 s fails a pass and
   delays an end. Not measured under load. **For S5c1** (comment, and decide the size).
2. **`4ac1c91e` sits on S5b's branch but belongs to S5a**: `dfe0e94d` alone has the old `e2e-consent-call.ts` line 225.
3. **T-048 README is out of date** after S5: it says a running call of a closed account is not ended and an accept gets 409
   `suspended`. Now `must-end.ts` ends it and accept answers `not_accepted`. **For T-048 S3b or later.**

Settled in the designs, no uncovered path found:
- **Block on a phone's old, closed account:** a running call and an open talk request count as connected and go on; only a
  new request is refused (T-048 design 4.2, T-041 S5 design 6, S6 design). **Settled, to be tested in S6a1.**
- **Closing vs pending talk requests:** the S6 design gives `endTalkRequestsOf` to S6b; none can exist before.

Checked, no problem: migrations 026-030 (no duplicate; `migrate()` applies every missing file by name); `closed` is refused
like any non-active account in accept, token and ring, and is a hang-up in must-end; all log codes are in one allow list.

## Waiting small points: where each would go (not repaired)
| Findings | File | Slice |
|---|---|---|
| F-T-048-241, 242, 261 | `lock-sites.ts` | S3a (do it before rebasing S3b and later) |
| F-T-048-244 | `packages/shared/src/auth.ts` comment | T-048 contract (orchestrator only, critical path) |
| F-T-048-322, 323, 324 | `db.ts`, README, `lost-connection.test.ts` | S7 |
| F-T-048-361, 363, 364 | README, `shown.test.ts` | S6 |
| F-T-041-961, 962 | `attendance.test.ts`, `docs/join-check.md` | S4c |

## What a real restack must repair, by slice
- **S5a:** rebase onto the new S4d (`caa0299e`), drop its old hook (C2), take `4ac1c91e`.
- **S5c1:** keep both `preClose` hooks (C3).
- **T-033 S3d:** merge the two sentences (C4). **S3e:** rebase onto S5d and apply C5. **Missing test to add then:** a failed
  Block notice, after the friend has left the list, names the kept name.
- **T-048 S1+S2:** repair the helper of `calls-must-end.test.ts` (R1). **S3b and S4b:** take the S3a tip `4dbb3157`; its
  scan wins (C6, C7); S4 and S6 then merged cleanly. **S7:** README placement (C8).

## Order and pull requests
The planned order works; no other looked clearly better. Needed: S4d before S5a, S5d before S3e, #197 before T-048 S3b,
S3a before S3b. A "CI round" is the three required jobs; each PR costs one on the PR and one on `main`.

**Version A, slices as they are: 36 PRs, at least 72 CI rounds (216 jobs).** T-047 S1, S2, S3; #197, #205, S3c, #206, S4a,
S4b, S4b2, S4e, S4c, S4d; S5a (with `4ac1c91e`), S5b, S5c1, S5d; #200, S3b, S3c, S3d, S3e, S3f; T-048 S1+S2, S3a, S3b, S4,
S4b, S6, S7; #201, #203, S4.3c, #204, S4.4a, S4.6. Nine need a repaired head and a new short review (S4d, S5a, S5c1, S3d,
S3e, T-048 S1+S2, S3b, S4b, S7); repair before pushing, or each repair costs another round.

**Version B, grouped, CHOSEN (D-421): 4 PRs, 8 CI rounds (24 jobs).**
| PR | Slices | Critical areas | Review only | Checked here |
|---|---|---|---|---|
| P1 | T-047 (3) + #197 to S4d (10) | calls, rooms | C1 | all runs, green |
| P2 | S5a, S5b, S5c1, S5d (4) | shared, calls, safety, rooms | C2, C3 | all runs, green |
| P3 | T-033 (6) | none | C4, C5 | all runs, green (backend: P2's) |
| P4 | T-048 (7) + phone test (6) | auth (small: shared, consent) | C6, C7, C8, R1 | all runs, red only R1 |

- Each head is new and needs records at exactly that head: Astra on all four, Opus on P1, P2, P4 (7 reviews). They can be
  short if the reviewer gets the slice heads with their PASS records and only the listed resolutions to read.
- One critical area per PR is not possible: `#205`, S5a and T-048 S1+S2 already mix areas by themselves.
- One-time exception to "one slice, about 400 lines, one critical area" (D-421): about 6,500, 2,000, 7,800 and 9,900
  changed lines, tests included.

## Recipe for the real branches
**1. If no slice head changed, do not merge again: the branches already exist as commits.** P1 `2e68b772`, P2 `a784310e`,
P3 `51d3849c`, P4 `935a706c` (each contains the one before). `git branch agent/T-NNN-<slug> <commit>`.
**2. If a slice head changed after review:** on its group branch, `git merge --no-ff <new head>`. Only the new commits can
conflict. A fix in an earlier group reaches the later ones in step 4.
**3. Only if rebuilding from scratch:** `git merge --no-ff <head>` for each head, in the order of the "Slices" table, and on
a conflict make the edit from `data/restack-rehearsal-hand-edits.diff` (same as `git show --remerge-diff <merge commit>`):
| Group | Hand edits, at the merge of | Files |
|---|---|---|
| P1 | S4d `19377682` (C1) | `logging.ts` |
| P2 | S5a (C2), S5c1 (C3) | `app.ts`, `logging.ts` both times |
| P3 | S3d (C4), S3e (C5) | `call-lifecycle.md`; `SignedInApp.tsx`, `CallLayer.tsx` |
| P4 | T-048 S3b (C6), S4b (C7), S7 (C8), then R1 as one commit | `lock-sites.ts` (+ test); `lock-sites.ts`; `README.md` |

**4. Put P2 (then P3, P4) onto `main` after the group before it was squashed.** `H` = the exact head that was squashed.
```sh
git switch <P2 branch>
git merge --no-ff H                 # brings late fixes of the earlier group; "Already up to date" if none
git fetch origin
git merge-tree --write-tree --merge-base=H HEAD origin/main          # prints TREE; go on only if it exits 0
git commit-tree TREE -p HEAD -p origin/main -m "merge main after the earlier group"      # prints C
git merge --ff-only C
```
- A plain `git merge origin/main` would raise 9 conflicted files in P2 again. Simulated here with a squashed P1: the recipe
  gave exactly P2's tree, and also kept one other change that had landed on `main` before the squash.
- A non-zero exit means `main` changed lines this group changes too: stop; do not commit that TREE (it holds markers).
- **Do step 4 before asking for that group's reviews:** it makes a new head, and records count only at the exact head.
  The push is a fast-forward of the own branch; no force push is needed.
- `data/` is untracked: copy the report, the diff and the patch to `ship/reports/` before this worktree goes.

## Not checked
- Any slice on its own on `main`; P4's full backend suite with the R1 patch; the recipe against GitHub's real squash.
- My resolutions have had no review. No contradiction above was reproduced, and the pool was not load-tested.
- No Android build and no phone: the native-bridge changes were typechecked and unit-tested only.
- Python 3.11 and 3.12 (CI), a fresh `npm ci` (installed packages came from a very similar lockfile), `npm audit`.
- The 98 phone-test script tests (`scripts/*.test.ts`) passed in group 6 but are in none of the five runs and no CI step.
- The 10 skipped backend tests and 10 todo mobile tests; the mobile warning "a worker process has failed to exit
  gracefully" (also not compared with `main`).

## Running notes
- Run backend tests from `services/backend`. `vitest --root services/backend` from `projects/yaarian` fails the startup
  tests (`pr139-r2/r3`), which spawn `src/index.ts` relative to the working directory. Not a conflict between slices.
- In group 4 a `--changedSince` run covered 84 of the 160 mobile suites without my asking first.
