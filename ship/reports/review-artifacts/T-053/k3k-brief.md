# K3k: the second repair of the codes and the lost phone, and small points of the staff command (T-053 K3c2, T-055 b2, CRITICAL)

Complete since 10:03 on 2026-12-26 (the Astra findings are the last table).

Branch `agent/T-053-k3k-second-repair` from `2d69468e1d1dd6972adc231274f542b9ff562692` (head of K3i). Part of: the staff command for the first small test (`docs/project-map.md`). This is the SECOND repair of K3c2; after it a serious fault goes to the user. Drafted findings and probes of the Opus reviewer, whose seat ran out before the end: `ship/reports/review-artifacts/T-053/k3stack-o/` in the main checkout `/home/fraz79/projects/paseo-trial-repo`, read only (`judged.mjs` holds the findings, `own/*.probe.test.ts` the reproductions). The orchestrator has read the code for 690 and 691: both are true. Read `k3i-brief.md` and `k3h-brief.md` beside this file, D-498, D-502, D-549 in `ship/decisions.md`, `docs/lessons.md` Parts C and D.

**First commit: the reproductions as red tests**, through the real `closeForPerson`, never by a bare UPDATE. Then:

| Id | What must be true |
|---|---|
| 690 (MAJOR) | Who closed the account is told truly everywhere: the screen of a closed account ("by the person" or "by us"), the report about that person, the refusal of a second reader. An account we closed has a `close_account` line in `staff_log`; one the person deleted has a row in `account_erasures` and no such line. One expression in `read.ts`, used by every reading that says it. What is HIDDEN for an account with a row in `account_erasures` (the bio and so on) stays hidden in both cases. A second reader at the question reads "A colleague has closed this account meanwhile. Nothing was done." and the way on |
| 691 (MAJOR) | What became of a closing or of a code stays on the screen through every failed reading, in all four menus, as for the decisions on a report: one way for all, in `state.sticky`, not a second one. The code itself is never kept: only the sentence about it |
| 692 | Asked once more after the code was made: if the command was left meanwhile, the last line says that a code was stored that nobody saw, that nobody can use it, and the way to a new one. The closing is named too if there was one |
| 693 | The result of a lift stands there once |
| 694 | "Only the report could not be shown." only when the decision was about THIS report |
| 695 | The way on is said where it works and left out where it does not: (a) the person is back already or barred, (b) already closed, (c) not there any more; also in the last line after Ctrl-C |
| 320 (T-055) | "Now the bio has other text." only when it has other text; "The decision is about the newer account" only when there was a decision |
| 696 | A test that notices, for each fault that stayed green in `k3stack-o/own/near.tsv` and `wide.tsv` and changes what a reader sees or what is written. At least: `who-closed-*`, `closing-untracked`, `plain-code-untracked`, `linked-code-untracked`, `refused-state-unsaid`, `sticky-*`, `idle-not-set-*`, `newer-suspended-is-living`, `fg-*`, `preserve-closed-not-compared`. One that changes nothing to see is named as such, with the reason |

**Added after the Astra review** (results `data/reviews/t053-k3stack-s.json`, `t055-b2-stack-s.json`; probes `ship/reports/review-artifacts/{T-053,T-055}/k3stack-s/`, `REPLAY.md` says how):

| Id | What must be true |
|---|---|
| 711 (MAJOR) | A code is not made for a command that was left. `makeInvitation` gets a question "is the command still there?" and asks it as the LAST thing before the COMMIT, after the waiting writes: left (Ctrl-C, SIGTERM, SIGHUP, terminal gone) means ROLLBACK, no code, no `invite` line, and the last line says that no code was made (and names the closing if there was one). This is the one change allowed in the transaction of `codes.ts`. What is left is a leaving during the COMMIT itself: there row 692 holds. Red tests: `c/hold.probe.test.ts` (plain and linked, Ctrl-C and SIGTERM, a writer that waits), `c/resume.probe.test.ts` (terminal closed) |
| 710 (MAJOR) | is row 691. Its red test is `ack.probe.test.ts`: the closing done, the answer of the COMMIT of the code lost, then two failed readings in menus 2 and 1: the sentence is still there, until a reading has been shown |
| 678 | is row 690 |
| 330 (T-055, MAJOR) | After an answer that got lost, no screen says "Nothing was done." about that decision, whatever the next reading finds (the account deleted, closed, bio empty or changed). It says that it is not known, and how it is now. The same in all decisions that can answer `unsure`, in ONE place. Red test: `confirm.probe.test.ts`, case `empty` |
| 331 (T-055) | is row 320 |
| 714 | The code is made only for the account that stood on the screen. At the word `code` (and after the closing) `makeInvitation` is told the account shown; if the newest closed account of the line is another one, nothing is made: "This person has had another account since. Nothing was done. Look the handle up again." |
| 712 (older than this work), 465 (**465 waits for the user's answer to question 57; build this row LAST, and only after my word**) | A window whose size changed while the command stood still (Ctrl-Z, resize, `fg`): the shell got the signal, not we, so the size is asked anew at SIGCONT, before anything is drawn (`process.emit("SIGWINCH")` makes Node read it; if you find a public way, better). If the width is another one than when the question was drawn, the old lines are not drawn again and the pending question takes no word: one sentence, and Enter leads back with "Nothing was done." |
| 332 (T-055), 713, 715 | Tests that notice: the bio compared again after the question; the handle in its frame at the bio question; `barred`, `falseOwner`, `noPlainTrack`; a page past the end with a total that is not zero; the question about keeping a closed report is never offered (`k3stack-s/faults.mjs`, both folders) |

**Do not touch:** what is decided and written (`decide.ts`, the transaction in `codes.ts` except rows 711 and 714), contract, migrations, limits, the server's own files. If one of them must change, stop and ask.
**Proof:** every fault ONE BY ONE with vitest's file cache off (`fsModuleCache: false`), proven loaded, taken back; a table: fault, test that turned red, or "not run".
**Size:** about 120 product lines; past 170 stop with a cut.
**Rules, checks and commands:** as in `k3h-brief.md`; test database `yaarian_k3k_test`, dropped by you by its full name. No older test is changed without my yes: name line and reason first. At most two test runs beside each other, each with its own database (`yaarian_k3k_b_test`). Your own co-author trailer. Text `data/pr-t053-k3k-body.md`, "not verified" first.
Read-back first (five lines), then wait for "go".
