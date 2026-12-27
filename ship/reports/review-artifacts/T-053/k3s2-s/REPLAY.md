# Astra K3s2 round two

Reviewed fd3493495c6481e33e7a0bd126aed035b207a4c0 against 9d9016706dd0b33fe2c4f5d2b329000d98ed780f with PR base 964d5afd8f69f2d0c2f48efc17614e93af018846. The delta has only menu.ts (+19/-9) and k3s-menu.test.ts (+167). The tests landed first. The only follow-up test edit before the fix was the directed 859 correction.

## Run from this detached worktree

Keep this directory at data/k3s2-s. Use existing dependencies and local Postgres with yaarian_k3s2s_test absent. Run sequentially.

    bash data/k3s2-s/saved.sh
    bash data/k3s2-s/delta.sh

The copies of the two saved runners use only yaarian_k3s2s_test for fixtures on 127.0.0.1. Each creates and drops that database by name. Both scripts completed and all three drops succeeded. At most two jobs run at once with one worker each. prepare.py documents how the local copies were made and is unnecessary for replay. All substitutions are in memory with --no-fsModuleCache and marks on module evaluation. The controls keep the head tests and load menu, decisions and read from the named commit. The scripts continue through expected failures. Inspect each log for its result.

## Evidence

| Cases | HEAD | Round one | PR base |
| --- | --- | --- | --- |
| K3s menu | 31/31 clean.log | 21/31 logs/tests1.log | 8/31 logs/testsbase.log |
| Astra saved | 24/24 verify.log | 18/24 logs/round1.log | 6/24 previous.log |
| Additional | 32/34 logs/delta.log | 19/34 logs/delta1.log | 15/34 logs/deltaBase.log |

Opus saved probes at HEAD passed 30/30 in logs/notice.log and 13/13 in logs/people.log. The saved 859 observation records before 1, after 1, list 0, menu 0. The earlier build brief's carry-over to list and menu was withdrawn. Plain b clears the answer. A failed pair read followed by a fresh sibling proceeds to it. No saved assertion needed editing.

- 850, 856 and 858 pass. Advice stays once beside the receipt through unsuccessful checks. The hung refresh took about two seconds. The regular report-list and bans routes both dropped the advice on recovery without bringing it back.
- 851, 852 and 857 pass. All 27 navigation cases pass in delta.probe.test.ts. The current report is open, closed or deleted. When the first lookup finds another report, the next read opens that sibling, loses it to deletion or fails. In those cases deletion of the current report is timed after the pair read. Otherwise the next read refreshes the current report, with a new sibling, no sibling or a failure. O means opened and R means refused, indexed from zero. No contradictory prompt or extra opening. Three reports remained reachable through four refusals and two full cycles.
- For 855 each of newest, empty, dropped and first in logs fails only its own case with the corresponding fault loaded. Empty uses the equivalent fallback to the old pair on an empty reread.
- For 859 consecutive refusals keep the answer and a second decision replaces it. F-T-053-861 is a test gap. My leakDecision mutation removes the reset at menu.ts line 452. See marks.txt, logs/leak.log (31 green), and logs/mutant.log (cross-report probe red). In SAY cross each tuple gives report text, count of the uncertain answer and count of the refusal. On Item1 the mutant shows Item0's answer after another refusal. Clean HEAD has zero there.
- F-T-053-860 accounts for both additional HEAD failures. In the last two cases of delta.probe.test.ts, the reader's account closes at refusal. A successor arrives before the report or list read succeeds. SAY recovered shows counts of restart advice and the prior decision per page. Advice remains on the successful screen and Enter. It was already stale on both controls. The duplicate on the list is fixed.
- T-055 point 445 passes cleanly. In bio.log the loaded repeatBio fault fails only line 245 with two warnings instead of one.

Used a stand-in terminal and isolated Postgres fixtures. Did not run the full staff suite, lock scan, typecheck, lint, end-to-end scripts, wider server or repository checks, real terminal or CI. No tracked edits. Scratch retained for copying.
