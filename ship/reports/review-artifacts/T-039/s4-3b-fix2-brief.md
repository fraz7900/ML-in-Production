# #204 (T-039 S4.3b, the one command for the phone test): fix pass 1 after the Opus review

First answer with your plan in at most fourteen lines (which file does what, what you cut, the size), then STOP until the orchestrator replies.

- Folder and branch as before (`t-039-s4-3-computer`, `agent/T-039-s4-3-computer`), base `20a42e63`. The findings with evidence: `/home/fraz79/projects/paseo-trial-repo/data/reviews/pr204-opus-r1.json` (F-T-039-881 to 895); the reviewer's scripts: `ship/reports/review-artifacts/T-039/pr204-opus-r1/` in the main checkout. The rules of `s4-3b-fix1-brief.md` stay (no phone, `adb`, Docker, Metro or LiveKit; commands; checks; nobody pushes to `main`).
- **What a person must be able to rely on: whatever goes wrong, `--stop` alone brings the computer and the phones back, or says in plain words what is left and which command ends it. A note is "stopped" only when that is true, and no state is a dead end.**

## The six MAJOR
1. **881:** `--stop` waits until the process is really gone: SIGTERM, wait up to 10 s, look again with the start time, SIGKILL, wait up to 5 s. Before each signal the start time is compared again. Still there: leftover, note stays.
2. **882:** the note says what is about to start BEFORE it starts. LiveKit: written before the script is called, taken out again on exit code 3 (it belongs to another run). Metro and the backend: the process is noted as soon as it exists, not when it answers.
3. **883:** `--stop` also cleans the phones. The note may hold, for each phone, the ports that this run added, whether it opened the app, and a **fingerprint**: a random salt of this run and the first 16 hex digits of SHA-256(salt + serial); never the serial. `--stop` lists the connected phones, matches them by fingerprint, closes the app and removes exactly the noted ports. A phone that is not connected has no mappings any more (they end with the connection): say so in one sentence and remind the person to close the app there; that is no leftover. If `adb` itself cannot be asked, it is one.
4. **884:** no printed command needs a phone to be chosen: for the phones the command is `npx tsx scripts/phone-call-test.ts --stop`.
5. **885:** a step that throws is reported as that step, with a fixed sentence for its cause (backend not ready, Metro not ready, port in use, database not reachable) and what to do now. Metro's last lines go through the text filter into a git-ignored file under `data/`, and the sentence names that file. No raw error on the screen.
6. **886 and 887:** `adb` and the scripts run in their own process group, so Ctrl-C reaches only the tool. If the outcome of adding a mapping is unknown (time limit, abort), the clean-up asks `adb reverse --list` and removes the port if it was not there before this run and is there now.

## The small ones
888 (say a leftover once), 889 (an exit code other than 0 whenever something is left), 890 (Docker off: the sentence says that Docker must be started first, then `--stop`), 891 (the note holds the number and start time of the tool itself: if that run is still alive, say "end it there with Ctrl-C", and `--stop` changes nothing), 892 (Ctrl-C is shown as a stop, not as a fault), 893 (a note that cannot be written: one sentence, exit code 1), 895 (every leftover has a command or a clear action).

## Tests (894)
Tests first, red before green. The 14 breakages of the reviewer that stayed green (`mutate.mjs`) each turn a test red now; say which you left out and why. For 881 and 886 use small real processes of your own (one that ignores SIGTERM; a stand-in script for `adb` such as `fake-adb.sh`), waiting for states and not for fixed times. A table test: a crash after each step, then `--stop`: nothing is left, or it is named with a command; then a new run can start. The privacy test also covers the fingerprint, the new sentences and the Metro file.

## Limits
- About 450 lines with tests; past 550 tell me first and propose a cut. Split `phone-test-servers.ts` if it grows past 400 lines (for example `phone-test-stop.ts`).
- `phone-test-cleanup.ts` may change only for the fields of the note. Not in this pass: 841, 842, 726, 746, 863, 864, step 7.
- WIP commits stay local; push once; text into `data/pr204-body.md` (no results of reviews). Finish with head, lines, what each test proves, results, open points.
