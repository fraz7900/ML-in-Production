# T-039 S4.4f: what the review of the whole command found (fix pass 1 of the phone test command)

You built S4.4a, b, e, c and d1. First answer with your plan in at most twelve lines (each finding: where and how; the size), then STOP until the orchestrator replies.

- **Base:** new branch `agent/T-039-s4-4f-astra` from `b0c9cdb2`, in the folder named in the message. No fetch.
- **Read in the main checkout** `/home/fraz79/projects/paseo-trial-repo` (read only): F-T-039-901 to 913 in `data/reviews/phone-command-astra-r1.json` (each with the exact way to bring it about) and the script `ship/reports/review-artifacts/T-039/phone-command-astra-r1/checks.mjs` (thirteen checks; run it from a folder `data/<name>/` of your worktree). D-428 in `ship/decisions.md`. The fresh Opus reviews had passed these parts: the doubles were kinder than the real tools. **So the first question for every repair is: what does the real tool do, and does the double do the same?**

## Repair (tests first: take the reviewer's checks over as your red tests)
1. **901, the link:** quoted for the phone's shell; the double of `adb shell` from now on joins its arguments with spaces and hands them to a real `/bin/sh`, as adb does. **Check every other `adb shell` call with that double too** (dates, `pm`, `curl`, `dumpsys`, `am force-stop`).
2. **902, 904:** before a mapping is removed, its present target is compared with ours; the note loses each phone item as soon as it is done, so a second `--stop` does only what is left (also when `--stop` itself ends in the middle).
3. **903:** `--stop` takes the same guard as a run, from before it reads the note until after its last write; two at once: the second says so in one sentence.
4. **905:** Ctrl-C is looked at between any two commands and before each phone; nothing new is begun after it, and what was installed or opened up to then is cleaned as noted.
5. **906:** install only after an answer that says "not there"; any other failure of the look is a stop with its cause.
6. **907, 912:** the database stays as long as the backend cannot be ruled out: untracked, or its start time not readable while the number exists. Unknown is never "gone".
7. **908:** the port check compares the exact phone-side port; the advice names the mapping that is really in the way, with a command that needs no serial (our `--stop`, or "unplug and plug in that phone").
8. **909:** each phone's clock against the computer's at that same moment; a slow answer is said as slow, not as a wrong clock.
9. **910:** no home path on the screen: `data/phone-test-metro.log`.
10. **911:** if the note cannot be written, nothing new is begun: no mapping, no app start; the run ends and cleans up what it knows.
11. **913:** no `curl` on the phone: its own sentence and a second way to ask (for example `nc`, or `toybox`), if one exists on Android 12 to 16; otherwise the way out.

F-T-039-1041 to 1045 follow as a slice of their own (S4.4g).

## Limits
- About 420 lines with tests; past 460 tell me at that moment. Split files before they pass 450 lines (moving only, own commit).
- No phone, `adb`, Docker, Metro or LiveKit. The 24 endings, the reviewer's thirteen checks and your own breakages at the end; independent checks side by side.
- Commands, scratch, one push, text (`data/pr-t039-s4-4f-body.md`, without results of reviews), short final message as before, with a list: which other `adb` doubles were kinder than the real tool, and what you changed there.
