# K3s2: one repair round for the staff menu (T-053)

Same folder, same branch `agent/T-053-k3s-menu-words`, from `9d9016706dd0b33fe2c4f5d2b329000d98ed780f`. The rules of
`k3s-brief.md` (beside this file) still hold: own test database, no heredoc, no `sed`/`perl` edits, no `rm`/`mv`, no
`git checkout` of files, never `npx`, at most two test workers. dcg block: stop, report code and command (D-162 and D-583
allow the Edit tool for your own files).

Round 1: Astra FAIL (850, 851, 852), Opus PASS with small points (855 to 859). Read `k3s-s/REPLAY.md`, `k3s-s/t053.json`,
`k3s-s/verify.probe.test.ts`, `k3s-o/REPLAY.md`, `k3s-o/t053.json`, `k3s-o/faults.mjs`.

Allowed files: `src/staff/menu.ts` and `src/staff/k3s-menu.test.ts`. If an older test turns red, or another file seems
necessary, stop and ask. Do not touch `test-read-fixtures.ts` (a "-" or many digits in a random handle can turn
"714: refuses a linked code" red about once in ten runs; pull request #213 already repairs that. If you meet it, say so
and run that file again).

## What must be true afterwards

| Point | Wanted |
|---|---|
| 850 and 856 (one cause: `keptNow`) | "Your account is gone. Nothing could be read. Start the command again." stands on its own beside a kept decision or receipt. It stays through every Enter while the reader is gone, or while that cannot be read (failed, busy, hung). It goes only when a read answers `ok`. The receipt beside it stays throughout, once. No line stands twice. Suggestion: with a sticky line present, `keptNow` still hands on this one line; other kept lines behave as today. |
| 851 and 852 (one cause: two reads that may disagree) | On `m`, keep `livePairOf`. If it answers and names another open report, go on as today. If it names no other one, OR if it fails, read the report on the screen again (`logOpen: false`) and decide from THAT read's `samePair`, the one the page and the prompt are built from: another report in it: go on to it through the same question; none: stay, with "No other open report.". So the sentence and an offer of `m` can never stand on one page, and a closed sibling is never opened from the old list. If the second read fails too, the existing way for a page that cannot be shown is right. |
| 857 | After a refusal, or when everything was seen, `m` never leads to the report already on the screen: put the current id back after `seen.clear()`. No second `open_report` line for it. |
| 858 | `report()` joins its kept lines and the new line without doubles, as `failedRead` does. |
| 859 | When `m` stays on the same page ("No other open report.", or the sibling was refused), the answer of the last decision that was kept stays too, and follows the reader to the list and the menu as after Enter. When `m` goes to another report, it is cleared as today (556, 577, 623). |
| 855 (tests only) | Tests that turn red for each of the four faults in `k3s-o/faults.mjs`: newestByTime (let `closed_at` and `lock_seq` disagree), emptyPairOpens, dropsAllKept, keepsFirstOnly. |

Keep it small: about 40 changed lines in `menu.ts`. If 859 for the refused sibling contradicts an older test, leave that
half out and tell me.

## Order

1. Commit the reproductions first as failing tests in `k3s-menu.test.ts`: 850 (live, busy and hung read), 856, 851, 852,
   857, 858, 859. Each must be red for its own reason (an AssertionError and a test count). The four tests for 855 are green
   at once and red under their fault.
2. Repair. Do not change a reproduction to make it green.
3. Plant faults one by one, with the file cache off and a mark that proves the load; table in your answer. At least: the
   advice dropped beside a receipt; the advice never dropped; the sentence decided from the first read; the old pair used
   after a failure; `seen` without the current id; doubles in `report()`; the notice emptied on a page that stays.
4. Run all of `src/staff`, `src/lock-sites.test.ts`, typecheck, lint. Say "not run" where that is so.
5. Commit, push your own branch, answer with the full head, the diff's size, the red and green counts, and the fault table.
   Leave your scratch until I have copied it. Skip `shipctl report`.

First answer in five lines (goal, larger feature, what not to touch, what depends on it, what you do not know) and stop.
