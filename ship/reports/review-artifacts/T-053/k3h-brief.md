# K3h: the last narrow pass of the staff command (Gemini Helium, after 06:29)

Branch `agent/T-053-k3h-last-pass` from `c27bec2f`. Read `ship/decisions.md` D-549 (how a repair is judged) and D-269 (last narrow pass: a MAJOR that is still open afterwards goes to the user), `k3e-brief.md` beside this file, and the findings in the main checkout `/home/fraz79/projects/paseo-trial-repo/data/reviews/`: `t053-k3e-astra-r2.json`, `t053-k3e-opus-r2.json`, `t053-k3g-opus-r2.json`, `t053-k3g-astra-r2.json`, `t053-k3c1b-opus-r2.json`. Reproductions: `ship/reports/review-artifacts/T-053/k3r2-opus/` and the Astra folder named in its findings.

Everything about the BIO (550, T-055 b2) is not in this slice: it is K3j, `k3j-brief.md`, right after it on your head. Extra evidence of Astra: `ship/reports/review-artifacts/T-053/k3r2s/`.

**First commit: the reproductions as red tests**, through the real command. Then:

| Id | What must be true |
|---|---|
| 573 (MAJOR, both reviewers) | What is known about the last decision ("Done.", or "It is not known ... Look again in a minute.") stays on the screen through EVERY failed reading, however often the reader types again and whichever list is opened, until a reading worked and was shown. Keep it as a value, not by comparing its sentence. |
| 556 (MAJOR at Astra, fixed at Opus) | A report that arrives while the reader goes through a line is shown before the menu says that nothing is left. Take Astra's case; Opus's cases stay green. |
| 621 = 574 (MAJOR, both reviewers) | List and total come from ONE statement, also when the page is empty: the row with the total comes back without a chosen row too. |
| 571 (MAJOR, Astra) | Closing and preserving a report compare with the flags (closed, preserved) that were ON THE SCREEN, before anything is asked. If they changed since the report was shown, nothing is decided and the screen says what changed; the reader decides anew. `freshReport` never takes over a flag silently. |
| 465 | A window that becomes narrow while the word is being asked: no decision is taken; the same after Ctrl-Z and `fg`, and no handle is drawn into a narrow window. |
| 623 | Declining one report with `m` does not block the way to the later ones. |
| 622 | After `fg` the letters typed before Ctrl-Z are shown again, or they are dropped; never counted unseen. |
| 548 | After "It changed meanwhile" the screen says WHAT changed. |
| 661 | A linked code while the same phone registers with an ordinary code: look at the phone again and begin anew, no "handle taken". |

**Tests that are missing:** 551, 468, 479, 491 (11 faults of Opus, first `bar-is-any-line`: somebody barred a second time must be liftable from the menu; and the 3 faults of Astra), 662 (closing an account wakes the running server). Plant each fault again, one by one, and give a table: fault, test, red or not run.

**Rules:** no older test is changed without my approval. Own test database `yaarian_k3h_test` on 127.0.0.1, dropped by you by its full name. Touched tests, `src/staff/**`, the lock scans, typecheck, lint; no full run; one worker. Push every 30 minutes. Commands: short and plain, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported and not walked around. No install, no fetch, no container, no pull request, no push to `main`. The repository is public. Text of the result: `data/pr-t053-k3h-body.md`, honest about what was not run.
