# T-039 S4.4d, part 1: reading what the phones say, and the verdict; and the last small points of the command

You built S4.4a, b, e and c; all passed their Opus reviews. First answer with your plan in at most ten lines, then STOP until the orchestrator replies.

- **Base:** new branch `agent/T-039-s4-4d1-verdict` from `b0c9cdb2`. Folder: named in the message.
- **Read in the main checkout** `/home/fraz79/projects/paseo-trial-repo` (read only), `ship/reports/review-artifacts/T-039/`: **`t039-s4-line-format.md` (locked)**; `t039-s4-harness.md` section 4 (the proofs) and 6 (privacy); F-T-039-1041 to 1045 in `data/reviews/s4-4e-opus-r1.json` and `s4-4c-opus-r1.json`.

## What it is for
When two phones talk, a person hears it; the computer must say whether the proof holds: **PASS, FAIL or UNKNOWN, never PASS by mistake.** This part is pure logic with tests and needs no phone. Part 2 connects it (logcat, `dumpsys` every 0.5 s, the guide for the person, the tone peer, `--rehearse`) after the app's call screen (S4.2) exists.

## Build (tests first), each in its own small file
1. **`phone-line.ts`:** the strict reader of the line format; everything else dropped unread, invalid ones only counted; gaps and restarts found.
2. **`phone-audio-dump.ts`:** from the text of `adb shell dumpsys audio`: is there a recording entry of OUR app that is not silenced; communication mode; speaker off. Three answers: yes, no, unknown. Written against the documented words of Android 12 to 16; anything not understood is unknown. No text of the dump is kept, shown or put into an error. Test texts are written by you, short, and marked as invented; the real ones come with the first phones.
3. **`phone-verdict.ts`:** the seven rules of section 4 for one 5-minute call and for the end and the block, from lines, dumps and taps of two phones (or one phone and the tone peer): the verdict and, for each rule, one plain sentence with numbers. FAIL beats UNKNOWN beats PASS; a missing input is UNKNOWN.
4. **1041 to 1045:** a container that ends at once and an image that cannot be fetched get their own cause; two containers of the test project, also stopped ones: the start refuses BEFORE Compose is called (Compose may remove one); the text on what the Metro file lets through; a test for the "left alone" line and the other two breakages; no fixed scratch folder and no fixed port in tests that can run side by side; the test that leaves a folder in `/tmp` cleans up in `finally`.

## Tests
For the verdict: a good call, and for each rule one input wrong, once as FAIL and once as UNKNOWN (table test); 47 and 48 known readings; one UDP reading; a sum that falls; silence for 15 s; the "I hear" tap missing; the microphone still on 10 s after the end; a restart in the middle. Random inputs: never PASS when one rule is not PASS. Each protection turns its test red once.

## Limits
- About 420 lines with tests; past 470 tell me first (then point 4 becomes its own slice). Files under 400 lines, functions short.
- No phone, `adb`, Docker, Metro or LiveKit. Not here: logcat, the loop, the tone peer, `--rehearse`, 841, 842, 941 to 945 (part 2).
- Independent checks side by side, each command about a minute at most; everything else as before: commands, scratch, one push, text (`data/pr-t039-s4-4d1-body.md`), short final message.
