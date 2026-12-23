# T-039 S4.4d2, parts a1 to a3: the recorder of a measured phone call: first review

Two real Android phones call each other for five minutes. The computer RECORDS: the fixed lines that each phone writes into Android's log, Android's own description of its sound, the server's facts, each with its time and the error of that time. **An Opus and an Astra reviewer then judge the run from this record (D-450); the program's own result is only a hint.** So the record must be complete and honest: what was not seen must be visible as not seen, and nothing private may be in it. Nothing has run on a real phone yet.

Your prompt says which object is yours; one result.
- **A = a1:** `f9a589c3`+`e3c4583f` (merge) `..3872d542`, 376 lines, pure functions: clocks and spans, the parts of a log line, the facts of a dump, the record and its file. Text `pr-t039-s4-4d2-a1-body.md`. Beside it the last touch of the hint, `636be6dd..f9a589c3` (four lines of code): look at it and say in the summary whether it is right.
- **B = a2 and a3:** `3872d542..58ab1a6b`, about 640 lines: the recording loops against stand-ins (`..d6b8d020`), then the real adb and database adapters and step 7 (`..58ab1a6b`). Texts `pr-t039-s4-4d2-a2-body.md`, `-a3-body.md`.
- `git log --first-parent` shows the merge; it is not under review except for conflicts solved wrongly.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-4d2-brief.md` (what was asked), the texts, `t039-s4-line-format.md`, `t039-s4-harness.md` sections 4 and 6 (rules, privacy), `s4-4d1-v2-plan.md`, F-T-039-1411 in `data/reviews/s4-4d1-v2-opus-r1.json`, `s4-4i-brief.md` (the command's rules), `rehearsal/bin/adb` (the stand-in); D-435, D-439, D-446, D-450.

## Judge A
1. **Times:** is the span of a line and of a dump right in every case: phone clock ahead, behind, drifting, jumping (network time, summer time), lines that arrive late or in bundles, samples that do not overlap, a computer that sleeps? Is a wrong time ever narrower than the truth? That is the worst fault here.
2. **What is kept:** only valid lines and the few facts of a dump. Try to bring a name, number, address, token, serial or home path into the file, into an error text, or into a count that gives it away.
3. **The file:** a crash at every moment leaves a readable file that says "not finished"; owner only; a full disk; two runs.
4. **Can two people judge the run from it?** Take the rules and a made-up run: what do you miss in the record, what misleads you?

## Judge B
1. **Nothing is silently missed:** cable out and back, a log reader that ends by itself, a dump that hangs or is cut, the app started anew, a phone that is slow, a gap between two readers. Is each a visible gap with its length?
2. **Processes:** each one that was started is ended and waited for, at Ctrl-C at every moment, twice, after an error; what stays after `kill -9` is named truly. Never a second reader beside the first.
3. **Android's commands:** the options of `logcat` and `date` and the forms of their output in Android's published source for versions 10 to 16; `-T` with the phone's time; the filter by uid; what `adb shell` does to quotes and line ends.
4. **The database facts:** read only, only of this run, no ids in the record, closed again; what if the backend has just gone? Try the queries against a real schema of your own on the local test Postgres (`isolatedDatabase` or the migrations), with calls made by the server's own code if that is cheap.
5. **Step 7:** the command's five rules still hold; what a person sees when a phone cannot be judged (Android 10, 11) or when the port mappings are gone.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. "status": open, fixed, not-fixed, regressed; "decision" stays null.
- Change no file in place; your own tests and copies only in `data/<name>` at the root of your folder, nothing in `/tmp`. At most 2 workers, about a minute per run, no full suite.
- **The user may be testing with two phones on this computer** (folder `t-039-201-review-opus`): never touch that folder, its processes, lock files, ports (3000, 8081, 17880, 17881) or the adb server. No phone, no real `adb`, Docker, LiveKit or Metro.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked command ends that step and is reported with its code; nobody uses `dcg allow-once`. No commit, push, fetch or install. Nobody pushes to `main`, force-pushes or deletes it. The files of others in `data/` stay unread; your scratch stays until the orchestrator has copied it.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify.
