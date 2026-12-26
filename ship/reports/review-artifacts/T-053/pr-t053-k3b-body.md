## T-053 K3b1: the staff command, reading only

Base: K3a4 (`0e4f5155`). No migration, no change in `packages/shared`, no package.

### What it brings
`staff/main.ts`: a command for a real terminal beside the running server. It shows the open reports, one report and what is in force now. It can change nothing.

| Brief point | What holds | Test (`staff/main.test.ts`) | Deliberate faults |
|---|---|---|---|
| Reach | No import path reaches `decide.ts`, `tell.ts`, `safety/`, account closing, or the store's close, reopen or preserve. | walks the imports from `main.ts` | none: the test reads the sources |
| 1 | Needs a terminal, fixed words only, no migration, refuses an older or newer database and a reader's account that is missing or gone. | the refusal tests | no-tty-check, newer, older, unknown-account, account-gone, settings, raw-error |
| 5 | Words of people only through `framed`; screen cleared after a report, after what is in force and at leaving. | stand-in terminal, pseudo-terminal | handle-unframed, words-unframed, no-clear-after-report, no-clear-at-exit |
| 6 | Exit codes 0, 1, 130; terminal usable again; a lost database can still be left. | pseudo-terminal through `script` | ctrl-c-code, gone-code |
| K3a3/K3a4 | Words for a person with no account and for a call that is not stored; the question and the reader's own reports. | stand-in terminal | no-gone-words, no-call-not-stored, no-question, no-about-you-line |

`db.ts`: `migrationFiles` is now exported.

17 faults, each red (`--fsModuleCache=false`).

### Results
At `0283bfdd`: typecheck, lint and `check.sh` pass; full backend suite 2949 passed, 10 skipped (203 files, 1 skipped, 636 s).

### Limits
- 559 changed lines (330 source, 229 tests and fixtures), over the 400 of `PROJECT.md`.
- Terminal tests use util-linux `script`; a closed terminal is tested by killing `script` with HUP ignored in the shell.
- The build and image do not hold this entry yet: `Dockerfile` and `check:image` are not on this base (note for the join).
- Decisions, typed confirmation and the README are K3b2.

## T-053 K3b2: preserve, suspend, ban, lift

Base: K3b1 (`0283bfdd`), head `34376f07`. `staff/decisions.ts` is the only file that reaches `decide.ts`.

| Brief point | What holds | Test (`staff/decisions.test.ts`) | Deliberate faults |
|---|---|---|---|
| 2 | After a report: preserve, suspend (until lifted only), ban. After a line of "in force now": lift. Nothing is offered against a person with no account, and nothing about the reader's own account. | the decision tests | gone-person-offered, preserve-offered-again, own-account-lifted, other-person-banned |
| 3 | One screen says what happens and what does not come back, about whom, with the reason; the word shown is typed. Before a lift it says whether a reporter has blocked the person and whether a deleted account closes for good. For grave cases the only reason is "our rules"; "adults only" needs `STAFF_ADULTS_ONLY=on` and a child-safety report. | the same | enter-confirms, no-come-back, no-status-now, grave-offers-all, adults-always, adults-for-any-grave, reason-ignored, wrong-reason-is-rules, no-undo-unsaid, no-blocked-line, no-deleted-words |
| 4 | Words for every answer; after `unsure` the state is read again; a newer account is named. | the answer tests | no-successor-words, busy-as-failed, unsure-not-read-again, unsure-report-wrong |

19 faults, each red. At `34376f07`: typecheck, lint and `check.sh` pass. The first full suite had one failure, the 100,000-character timing test of `clean-text` (15.5 s against 10 s, load 5.7); the repeat passed: 2971 passed, 10 skipped. 408 changed lines.

The K3b1 reach test was changed on purpose: it now holds that only `decisions.ts` imports `decide.ts`.

## T-053 K3b3: close a report, and the README

Base: K2f (`032823a1`), head `3471d419`.

| Brief point | What holds | Test (`staff/decisions.test.ts`) | Deliberate faults |
|---|---|---|---|
| 2 | A report that is not closed can be closed with one of the six results and one sentence. | closes a report | close-offered-again, other-result |
| 3 | The screen shows result and sentence (framed), says that the command cannot open it again, and takes the typed word. An empty sentence, control signs and more than 500 characters are refused. | the same, and the refusals | close-without-word, no-reopen-unsaid, note-unframed, empty-note, control-signs, long-note |
| 4 | Words for each answer; `busy` for a held report; `unsure` for a COMMIT without an answer, then the state read again. | the answer tests | closed-words, close-busy-as-failed, close-unsure-as-failed, unsure-says-preserved |
| 8 | README "The staff command": start, settings, what it can and cannot do, what to do after "not known". | `account-status.test.ts` still holds | none (words) |

12 faults, each red. At `3471d419`: typecheck, lint and `check.sh` pass; full backend suite 2988 passed, 10 skipped (205 files, 1 skipped, 686 s). 179 changed lines.

The K3b1 reach test now allows `closeReport` in `decisions.ts` (and the store) only.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
