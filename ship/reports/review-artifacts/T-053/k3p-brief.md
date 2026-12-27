# K3p: the confirmation page always carries the notice, exactly once (T-053)

Narrow pass (D-269): one MAJOR, one MINOR, nothing else. From `ad5d066c6e5ae9a8a99b914309f7c7745e78e4fe`, branch `agent/T-053-k3p-notice-page`.
Evidence: `k3o-s/` (`t053.json`, `REPLAY.md`, `terminal.log`, `tty.probe.test.ts`, `session.mts`, `before.mts`).
Files: `services/backend/src/staff/menu.ts`, new `k3p-notice.test.ts` there, one test in `k3o-once.test.ts` (792, approved here). Nothing else.

**Cause.** The screen can be cleared between the main menu and a confirmation page without the menu printing again (Ctrl-Z and `fg` while the handle is looked up; or 3, Ctrl-Z, `fg`, Enter, yes). K3o removed the second print in `lostPhone`, so the notice of the last decision is then missing on the page where the reader confirms. Printing it without clearing first gives it twice (790).

**Repair, one place.** `askConfirmedWord` gets the notice. When there is one, it starts a fresh page: clear, then the notice, then the page, in one `print`. When there is none, everything stays as it is now.

| Id | What must be true afterwards |
|---|---|
| F-T-053-840 (MAJOR) | On each of the three confirmation pages ("Type close", "Type code", "Type new") every sentence of a notice that is still kept stands exactly once, whether or not the screen was cleared on the way. `lostPhone` still forgets the notice once the lookup has shown an account (also for the own, suspended, banned and closed-with-newer answers); "3, no" does not forget it, as now. |
| 790, 780, 781, 785, 793 | Unchanged, by their unchanged tests. |
| F-T-053-841 (MINOR) | Test 792 also requires, on the first page after the decision, "What was true then could not be read. Look again before doing anything." exactly once. |

**Tests, first commit, red before the repair:**
1. Stand-in terminal, screen cleared from outside during the lookup after a closing whose answer was lost: "Type code" page, each sentence once. (An answer function or the pool may clear the stand-in's page.)
2. The same with a code that was made ("A code was made."), then 4 and a living account: "Type close" page.
3. After "A code was made.": 3, no, screen cleared: "Type new" page.
4. The real command in a real terminal, as the existing terminal tests do it (`k3m-terminal.test.ts`, `k3k-resume.test.ts`): 3, no, new, Enter; 3, Ctrl-Z, `fg`, Enter, yes, handle: "A code was made." stands once on the "Type close" page.
Each also counts that no sentence stands twice. If an older test becomes red, stop and tell me; do not change it.

**Planted faults, one by one, file cache off, proven loaded by a mark:** the notice not given to `askConfirmedWord` in `lostPhone`; the same in `inviteCode`; no clear before it; `swallowFailed` (841, `k3o-s/faults.mjs`).
Own database `yaarian_k3p_test`, dropped by its full name. Scratch `data/k3p/`. Run `src/staff`, `src/lock`, typecheck and lint.
