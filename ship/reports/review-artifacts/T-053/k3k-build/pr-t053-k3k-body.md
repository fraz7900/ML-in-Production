## Not verified

- The full Yaarian backend suite was outside the requested scope. The staff and lock-site suites ran in full.

## Repairs

| Row | Change and reproduction |
| --- | --- |
| 690 / 678 | One SQL expression checks staff closure in the existing reads. Exact-handle and report screens name who closed the account. A second reader is sent back with the colleague's closure named. The erased account's present bio stays hidden. |
| 691 / 710 | The result sentence goes through `state.sticky`. The real invitation COMMIT loses its acknowledgement in the reproduction. The sentence survives continued failure in menus 2, 1 and 4, appears on the recovered reading and is consumed there. |
| 711 | The terminal presence check runs once after both writes, before the transaction callback returns. Leaving rolls back the invitation and log. Tests cover Ctrl-C and SIGTERM for plain and linked codes, and terminal loss for a plain code. |
| 714 | Under the existing lock the displayed account must match the actual linked target. The reproduction registers again with the same handle, closes the successor, and confirms the old screen. No additional invitation is stored. |
| 330 | All moderation decisions that can return an uncertain outcome share the same formatter. The empty-bio reproduction loses the real COMMIT reply and deletes the account before the read-back. |
| 692 | When Ctrl-C occurs while COMMIT is waiting, a stored code is never displayed. The last line names the unseen code and the way to make another one, and names the confirmed closing for a linked code issued after closure. |
| 465 / 712 (D-562) | SIGCONT refreshes the terminal size before replay. A width change clears the old screen, discards the stale answer, and cancels a pending confirmation or defaulted reason prompt. At a report menu, Enter redraws the report with its completed decision. Real tmux tests cover narrow and still-usable changed widths, unchanged width, a running resize, the reason default, and the completed report. |
| 693–695, 320 / 331 | A lift result appears once. A report failure is attributed to the current report. Refusals give the applicable way on. A changed account with the same bio no longer implies changed text or a completed decision. |
| 696, 332, 713, 715 | Added progress, attribution, terminal-cache, sticky-read, report-flag, list-total and bio-confirmation coverage. |

## Row 330 paths before repair

| Decision | Prior behavior when the acknowledgement was lost |
| --- | --- |
| Suspend, ban, lift | The notice said the result was unknown and read back current account status. No contradictory refusal sentence in that path. |
| Close a report, preserve a report | The notice said the result was unknown and read back both report flags or that the report was gone. No contradictory refusal sentence in those paths. |
| Empty a bio | The deletion branch appended `Nothing was done.` even when the write committed. The command now reports the uncertainty and the present account or bio state. |
| Close an account | The separate notice already said the closing was unknown. The common formatter retains the code follow-up when the read-back shows a closed account. |

## Verification

- `1fb87856` recorded ten red reproductions. The same ten passed after `5b5d5927`. The 93 affected existing tests also passed.
- `de114ca2` passed 19 focused tests. The two deferred-lock cases for 692 waited inside COMMIT before sending Ctrl-C.
- `5f5df62a` preserved the inherited test work. All 61 focused tests passed after fixing the exact-optional reader fixture, opening the test reports before closing them, and following the unique-handle constraint in the reuse fixture.
- `d275958e` recorded red reproductions for 465 and 712. The unchanged-width control passed on the old code. The final resize and replay tests passed all 8 cases.
- On `yaarian_k3k_test`, the staff and lock-site suites passed 897 tests in 52 files. The S0 scan reported 68 lock sites and zero violations. Workspace typecheck, lint, and the repository-wide `scripts/check.sh` gate passed.
- Final pushed head `90322c23`.

## Fault replay

Each fault ran in its own Vitest process on `yaarian_k3k_b_test` with `fsModuleCache: false`. The runner proved execution in the mutated module, including inside the real tmux child. The runner changed modules in memory. All 65 faults loaded, and 64 failed their focused test.

`found-oldest` changes only the order of an exact case-insensitive handle lookup. The unique index `accounts_handle` on `lower(handle)` limits it to at most one row. The control proves duplicate handles are refused and that a reused handle finds the living account once the old handle is retired.

| Fault | Result | Focused test |
| --- | --- | --- |
| `who-closed-always-person` | red | `k3k-repro.test.ts` · 690: names a staff closing on the account and report without exposing the current bio |
| `who-closed-never-said` | red | `k3k-repro.test.ts` · 690: names a staff closing on the account and report without exposing the current bio |
| `idle-not-set-plain-code` | red | `k3k-repro.test.ts` · 696/713: tracks the full sequence for a plain issuance |
| `idle-not-set-lost-phone` | red | `k3k-repro.test.ts` · 696/713: tracks the full sequence for a linked issuance |
| `plain-code-untracked` | red | `k3k-repro.test.ts` · 696/713: tracks the full sequence for a plain issuance |
| `linked-code-untracked` | red | `k3k-repro.test.ts` · 696/713: tracks the full sequence for a linked issuance |
| `closing-untracked` | red | `k3k-repro.test.ts` · 696/713: tracks the full sequence for a close issuance |
| `running-untracked` | red | `k3k-repro.test.ts` · 696/713: tracks the full sequence for a plain issuance |
| `refused-state-unsaid` | red | `k3k-repro.test.ts` · 696: tracks the closing even when the code was refused (barred) |
| `interrupted-state-unsaid` | red | `k3k-repro.test.ts` · 696: leaving during a confirmed closing tracks that no linked code was made |
| `newer-suspended-is-living` | red | `k3k-repro.test.ts` · 696/713: says which newer account is barred (suspend) |
| `closed-handle-raw` | red | `k3k-repro.test.ts` · 696: a real staff closing shows a framed handle and both dates |
| `closed-no-age` | red | `k3k-repro.test.ts` · 696: a real staff closing shows a framed handle and both dates |
| `barred-between-unsaid` | red | `k3k-repro.test.ts` · 696: a bar during confirmation prevents any staff closing attempt |
| `idle-not-set-bar` | red | `k3k-repro.test.ts` · 696: starts suspend confirmation with idle before tracking its answer |
| `idle-not-set-close` | red | `k3k-repro.test.ts` · 696: starts close confirmation with idle before tracking its answer |
| `idle-not-set-lift` | red | `k3k-repro.test.ts` · 696: starts lift confirmation with idle before tracking its answer |
| `idle-not-set-preserve` | red | `k3k-repro.test.ts` · 696: starts preserve confirmation with idle before tracking its answer |
| `idle-not-set-empty` | red | `k3k-repro.test.ts` · 696: starts empty confirmation with idle before tracking its answer |
| `throw-is-not-tracked` | red | `k3k-repro.test.ts` · 696: a refused decision with a thrown result is still tracked as uncertain |
| `sticky-kept-at-idle` | red | `k3k-repro.test.ts` · 696: starting another write clears the previous decision's sticky sentence |
| `sticky-not-in-main-menu` | red | `k3k-repro.test.ts` · 691/710: retains the uncertain code and confirmed closing over failed reads until a successful display |
| `sticky-not-in-list` | red | `k3k-repro.test.ts` · 691/710: retains the uncertain code and confirmed closing over failed reads until a successful display |
| `sticky-stays-in-list` | red | `k3k-repro.test.ts` · 691/710: retains the uncertain code and confirmed closing over failed reads until a successful display |
| `sticky-not-in-bars` | red | `k3k-repro.test.ts` · 696: a pending outcome appears on a successful in-force read and is then consumed |
| `sticky-stays-in-bars` | red | `k3k-repro.test.ts` · 696: a pending outcome appears on a successful in-force read and is then consumed |
| `sticky-not-set-by-lift` | red | `k3k-repro.test.ts` · 696: an uncertain lift remains visible through subsequent failed report reads |
| `sticky-only-for-done` | red | `k3k-repro.test.ts` · 696: an uncertain lift remains visible through subsequent failed report reads |
| `sticky-stays-on-report` | red | `k3k-repro.test.ts` · 696: a result shown by a successful report reread is not shown again on the list |
| `preserve-closed-not-compared` | red | `k3k-repro.test.ts` · 696: preserving rechecks the closed flag under the write transaction |
| `preserved-closed-not-compared` | red | `k3k-repro.test.ts` · 696: a stale preserved-report check also compares the closed flag |
| `preserve-without-flags` | red | `k3k-repro.test.ts` · 696: preserving rechecks the closed flag under the write transaction |
| `fg-draws-narrow` | red | `k3k-resume.test.ts` · 696: foregrounding does not replay cached text in a narrow terminal at an unchanged width |
| `fg-shows-cleared-lines` | red | `k3k-resume.test.ts` · 696: foregrounding does not replay a cleared line at an unchanged width |
| `empty-any-shown-text` | red | `k3k-repro.test.ts` · 332: checks the bio again before it asks for confirmation |
| `empty-offers-deleted` | red | `k3k-repro.test.ts` · 696: a barred person's deletion is named at the bio reread |
| `in-force-total-of-rows` | red | `k3k-repro.test.ts` · 715: keeps a nonzero total on an empty in-force page |
| `barred` | red | `k3k-repro.test.ts` · 696/713: says which newer account is barred (suspend) |
| `falseOwner` | red | `k3k-repro.test.ts` · 696/713: distinguishes a person's own deletion from staff closing on both screens |
| `noPlainTrack` | red | `k3k-repro.test.ts` · 696/713: tracks the full sequence for a plain issuance |
| `noRecheck` | red | `k3k-repro.test.ts` · 332: checks the bio again before it asks for confirmation |
| `unmarked` | red | `k3k-repro.test.ts` · 332: frames the account handle in the bio confirmation itself |
| `wrongTotal` | red | `k3k-repro.test.ts` · 715: keeps a nonzero total on an empty in-force page |
| `noClosed` | red | `k3k-repro.test.ts` · 715: does not ask to preserve after another reader closes the displayed report |
| `714-stale-binding` | red | `k3k-repro.test.ts` · 714: refuses a linked code if the displayed account was succeeded and the successor was closed |
| `330-contradictory-result` | red | `k3k-repro.test.ts` · 330: an acknowledged database write with a lost reply stays uncertain after the person deletes the account |
| `694-unrelated-report` | red | `k3k-repro.test.ts` · 694: gives the reason another report could not be shown after a decision on the first |
| `after-close-hint` | red | `k3k-repro.test.ts` · 695: explains how to get a code after an intervening closing |
| `newer-status-any` | red | `k3k-repro.test.ts` · 696: a successor that is already closed is not called a newer living account |
| `found-oldest` | green | `k3k-repro.test.ts` · a living account with a reused handle |
| `own-line-lift` | red | `k3k-repro.test.ts` · 696: a own in-force line cannot be lifted |
| `narrow-bars-lift` | red | `k3k-repro.test.ts` · 696: a narrow in-force line cannot be lifted |
| `state-reason-unsaid` | red | `k3k-repro.test.ts` · 696: explains the current suspension reason and end after an uncertain answer |
| `state-end-unsaid` | red | `k3k-repro.test.ts` · 696: explains the current suspension reason and end after an uncertain answer |
| `live-pair-closed-too` | red | `k3k-repro.test.ts` · 696: re-reads the report pair after m (closed sibling) |
| `live-pair-of-one-account` | red | `k3k-repro.test.ts` · 696: re-reads the report pair after m (earlier account) |
| `main-invitation-not-given` | red | `k3k-terminal.test.ts` · 696: staff command final screen (gate off) |
| `main-line-when-left-only` | red | `k3k-terminal.test.ts` · 696: staff command final screen (normal exit) |
| `main-code-unknown-unknown` | red | `k3k-terminal.test.ts` · 696: staff command final screen (uncertain linked code) |
| `711-no-last-check` | red | `k3k-terminal.test.ts` · plain code, Ctrl-C |
| `692-shows-after-commit` | red | `k3k-terminal.test.ts` · 692: a linked code committed after Ctrl-C is never displayed |
| `712-size-not-refreshed` | red | `k3k-resize.test.ts` · 712: resumes the staff command at 80 columns |
| `712-width-not-compared` | red | `k3k-resize.test.ts` · 712: resumes the staff command at 80 columns |
| `465-word-still-taken` | red | `k3k-resize.test.ts` · 712: resumes the staff command at 80 columns |
| `465-reason-takes-default` | red | `k3k-resize.test.ts` · reason choice: resumes the staff command at 80 columns |
