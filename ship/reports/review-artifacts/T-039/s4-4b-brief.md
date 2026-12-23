# T-039 S4.4b: the text filter, and the last points before a person uses the phone test command

You built S4.4a; it passed its review at `7c92fdad`. First answer with your plan in at most ten lines, then STOP until the orchestrator replies.

- **Base:** new branch `agent/T-039-s4-4b-filter` from `7c92fdad`, same folder. No fetch.
- **Read in the main checkout** `/home/fraz79/projects/paseo-trial-repo` (read only): F-T-039-961 to 967 in `data/reviews/s4-4a-opus-r1.json` with the scripts in `ship/reports/review-artifacts/T-039/s4-4a-opus-r1/`; 726 in `data/reviews/pr203-opus-r1.json`, 746 in `data/reviews/pr203-astra-r1.json`; `t039-s4-harness.md` section 6 (privacy).

## What it is for
**After this slice a person runs the command with two real phones.** Nothing private reaches the screen or a file, a LiveKit that is not ours is never stopped, and no sentence sends a person in a circle.

## Build (tests first)
1. **726, 746, the filter.** Two rules: (a) our own output is fixed sentences plus selected, checked fields (a port, a process number, our own database name, a container id); no foreign text passes to the screen at all, except the lines of our own LiveKit script, and those only if they match its known sentences. (b) The Metro file takes foreign text: rather remove too much than too little. Remove IPv4 and IPv6 addresses, MAC addresses, tokens and keys with their VALUES (`Authorization`, `access_token`, `secret=`, JWTs), handles, home paths, the serials of this run in any letter case, and device names. A line that still holds a long random-looking word is dropped as a whole and counted ("3 lines left out"). Package names (`@livekit/react-native`) and versions (`14.0.0.1` beside a version word) may survive; if that is hard, they may go. List in the text what the filter does not catch.
2. **961:** beside the owner stands the id of the container that this run started, written after compose has ended; `--stop` stops only that id. If the id is not known (the tool died in between), say so and name the way by hand instead of stopping something.
3. **962:** Ctrl-C ends the script only while it waits for a running start; once the stop has begun, it finishes.
4. **963:** a refusal of the script shows its own ERROR line (known sentences, see rule 1) and the way out for that cause; the Docker sentence only when Docker is the cause; a start that lasts too long: "LiveKit is still starting; run --stop again in a minute".
5. **964, 966, 965:** the two states without a way out get their sentence; the test that needs free ports gets a stand-in for the port check; tests for the three breakages.
6. **967:** the text names the two known gaps.

## Limits
- About 330 lines with tests; past 380 tell me first and propose a cut. `phone-call-test.ts` stays under 450 lines: split it first if you must touch it (moving only, own commit).
- Only the phone test scripts, `phone-test-livekit.sh`, their tests and the jest entry. By hand the LiveKit script behaves as before.
- Not here: the tests for 927 and 894 (S4.4c), measuring (S4.4d), 841, 842.
- Start no phone, `adb`, Docker, Metro or LiveKit. Never touch `projects/yaarian/data/phone-call-test.json`. Checks, commands, scratch, push and text (`data/pr-t039-s4-4b-body.md`) as in S4.4a.

Finish with a short message: head, lines, what each test proves, the 24 endings again, open points.
