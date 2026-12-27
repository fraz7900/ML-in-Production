# Replay of the Opus review (O) of 27db3829

From the root of the worktree, one plan or several, one after the other:

`node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3m-o/replay.mjs <plan> [<plan> ...]`

It creates `yaarian_k3mo_test` on 127.0.0.1 and drops it by its full name, writes `logs/<label>.log`, and uses tmux only on
sockets of its own. One vitest run at a time, one worker, vitest's file cache off. No tracked file is changed: faults are planted
while a module loads and leave a mark in `marks.txt`.

| Plan | What | Expected |
|---|---|---|
| people | questions 2 and 4, candidates 1, 5, 6, 7 | 11 green, facts printed |
| T053 | the same at bc1f3e43 | red where the base has no closing; only case 5 counts |
| said, said53 | sentences beside a fresh page (760), own line (761), head and base | head 2 red, base 1 red |
| bio435 | F-T-055-435 at the head and at e1f56197 | red on both |
| sweep | every answer, four loops, four kinds of outage | green; judge the lines TWICE and LOST |
| last | 766 in tmux | green, facts printed |
| old-m, old-m-tty, old-k, old-k-races, old-k-tty, old-k-tty2 | the older probes | see below |
| clean | the near tests without a fault | green |
| f1 to f8, c1, c2, g1 to g5, resta, restb (with `WIDE=<fault>`) | planted faults | see the table |

`sweep53` cannot run: the base has no closing. The plan `clean-main` was not run.

## Older probes that are red, and why

| Probe | Reason |
|---|---|
| m/loops: after close living, barred | 781 |
| m/loops: lost closing reply then failed reads | 780 |
| m/loops: preserve fail once, unsure | 785 |
| m/loops: reader returns | 783 |
| m/loops: bio changes between refusal and first redraw | 435 |
| m/loops: missing declined report | the other report is really gone; Astra did not count it, nor do I |
| m/own/terminal: menu width corrected | 784 |
| k/fresh: a changed handle before the word | a rename straight in SQL, on the known list |
| k/own/final 695 | asks for "type code.", taken away by K3m on purpose |
| k/own/redraw report after delete, k/own/tty F | ask for a page redrawn after `fg`, taken away by K3m on purpose |

## Planted faults, one by one unless said otherwise

| Fault | First red test |
|---|---|
| asked-before-writes | k3k-terminal, 711 plain code, Ctrl-C (planted in the child process) |
| invite-waits-forever | k3k-repro, 691/710 |
| refused-code-is-unsure | **none** (768 b) |
| lost-closing-says-nothing-done | k3c1b, 533 |
| closing-tells-nobody, closing-without-line | codes, closes a living account |
| deletion-not-compared | k3d2-points, 476 |
| same-bar-again-not-seen | k3f-repro, 576 |
| bio-of-deleted-emptied | bio, answers already, changed ... |
| bio-of-newer-account | k3k-repro 320 and k3j-repro 182 (planted with three others; the names of the tests tell which) |
| preserved-meanwhile-closed | k3h-repro, 548 |
| closing-not-remembered | k3k-repro, 691/710 |
| old-result-under-new | k3k-repro, 696 |
| other-account-closed | k3k-repro, 714 |
| report-word-after-enter | k3l-fresh, 743 |
| pair-goes-in-circles | k3h-repro, 623 |
| last-line-hides-unknown-code, last-line-after-q | k3k-terminal, 696 final screen (child process) |
| closing-not-in-decisions | **none** (768 a) |
| bio-line-not-in-decisions, deleted-bio-shown | bio |
| own-bar-counts-not-own | decisions, the reader's own account |
| number-kept-by-living | k3c1b, 535 a, 4 of 4; the test named 661 stays green (768 c) |
| limit-not-for-null, limit-by-the-minute, bio-with-a-call, unknown-prompt-throws, opener-language-lost | bio-opener-missing |

The two without a red test were run over all non-terminal staff tests, but not over the terminal tests.
