## What this changes

The staff command's menu says what is true now (T-053, with point 445 of T-055). Server only, `services/backend/src/staff/`: `menu.ts`, `decisions.ts` (one sentence), `read.ts` (one added yes/no value), a new test file `k3s-menu.test.ts`, and small approved changes in three older test files.

- A lost-phone look-up of an outdated closed account says at once that the person had another account since, before asking for the word (763).
- "Your account is gone … Start the command again." stays until a read shows that the account is there again, also beside a receipt, and never stands twice (783, 850, 856).
- `m` (more reports about the same two people): "No other open report." and an offer of more reports never stand on one page; a report closed meanwhile is not opened; the report on the screen is not opened a second time; the last decision's answer stays on the page (762, 851, 852, 857, 859).
- A failed read is said once (767, 858). A window that was too narrow, a mistyped handle, or a refusal no longer hides or repeats an answer (784, 820, 821).
- Tests for 445, 768 (a, b), 822, 823, 845 and 855.

No new package, no database change, no change to the app.

## How it was checked

- Two review rounds. Round 1: Astra FAIL (850, 851), Opus PASS. One repair round. Round 2 at `fd3493495c6481e33e7a0bd126aed035b207a4c0`: Astra PASS, Opus PASS, for T-053 and T-055.
- Every reproduction was red before its repair. Planted faults: 16 in the first round, 11 in the repair, each proven loaded and red.
- All 528 staff tests, the lock scan, typecheck, lint and `npm run test:e2e` are green at that head.

Known and left for later (MINOR): F-T-053-860, 861, 865, 866; 751, 764 to 766, 768 (c), 720 to 724.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
