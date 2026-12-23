## T-039 S4.4f, part B: cleanup and `--stop` touch only what is still this run's

Stacked on `agent/T-039-s4-4f-a-real-shell`.

- F-T-039-902: a port mapping is removed only while it still leads where the run sent it, also after a successful add.
- F-T-039-904: each phone item leaves the run note as soon as it is done, in a run and in `--stop`, so a second `--stop` does only what is left.
- F-T-039-903: `--stop` takes the same guard as a run; a second one says that something is still running and changes nothing.
- F-T-039-905: after Ctrl-C a command that is running is waited for and no other is begun; a phone not yet touched is not marked or cleaned.
- F-T-039-907, 912: a backend that is untracked, or whose start time cannot be read while the number exists, keeps the database. Such a process gets no signal.
- F-T-039-910: the screen says `data/phone-test-metro.log`.
- F-T-039-911: if the run note cannot be written, no further mapping or app start happens, and what was done is cleaned.

### Changed older tests, old and new rule
- A write of the note that failed in the middle of a run did not stop it. Now nothing new is begun; the test of the last write lets the writes fail from the last step on.
- The Metro failure named the whole log path. Now it names `data/<file>`.
- A successful mapping was removed without looking. Now the list is read first; the doubles remember their mappings.

### Checks
Scripts type check, `npm run typecheck`, `npm run lint`, the script tests, the phone tests in `apps/mobile` (20), `bash scripts/check.sh`. The 24 endings with stand-in `adb`, Docker, backend and Metro: nothing of the test is left. Protections taken out one at a time in a copy: each turns a test red.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
