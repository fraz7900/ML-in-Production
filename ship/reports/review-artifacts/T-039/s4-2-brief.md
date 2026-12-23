# T-039 S4.2: the app's test screen, part 2: the call, and the line that reports it

You built S4.1. First answer with your plan in at most ten lines (what in the design does not fit today's code, how you cut it, the size), then STOP until the orchestrator replies.

## What it is for
After S4.1 the two phones are friends who may call each other. **After this slice one person taps Call, the other taps Accept in the app's own call screen, and they hear each other** (first on real phones, later for users). Everything that rings, connects, records and ends is the app's own code; the harness only switches it on for itself and reports what happens.

- **Base:** new branch `agent/T-039-s4-2-harness-call` from your S4.1 head, same folder. No fetch.
- **Read in the main checkout** (read only), `ship/reports/review-artifacts/T-039/`: **`t039-s4-line-format.md` (locked)**; `t039-s4-harness.md` sections 1 ("The three switches stay false"), 2 (after the table), 4 (table of facts), 6; `t039-s3-android-bridges.md` or `s3-brief.md` as far as you need the bridges. D-004, D-265, D-272, D-280, D-293, D-302, D-426 in `ship/decisions.md`. The design is older than T-033 and T-041: check every name.

## Build (tests first)
1. **`dev/harnessNative.ts`:** the real Android parts through `createAndroidDevNative` (guard, LiveKit SDK, room, capture, audio), so that the app's own call runtime gets them; the room is kept for reading statistics. In the notes of #201: the LiveKit library must be loaded BEFORE the first call, because the first configuration of the audio has a 2-second limit.
2. **The runtime:** made first in the session scope under the key that `CallLayer` uses, with capture and accepting switched on for this runtime only; the switches in `rollout.ts` and `captureConfig.ts` stay `false`. A test shows that the harness and `CallLayer` get the same object.
3. **`dev/HarnessCall.tsx`:** after "Ready": a Call button (only when the server says that both allow calls, through the app's own start handler); the app's own call screen on top (ringing, Accept, End, Block, Report), without a friend's name; while connected a clock and one button "I hear the other side"; after the call "Call again". What S4.1 left open: the event socket, the refresh on return to the foreground, the notice box of a failed block.
4. **Nothing in `dev/` accepts a call by itself.** The existing test keeps it so.
5. **`dev/harnessStats.ts`:** transport of sending and receiving, bytes summed over ALL candidate pairs, received audio energy, microphone on or off as the app knows it; anything not readable is `null`.
6. **`dev/harnessLine.ts`:** the only file in `dev/` that may log, exactly the locked format; a value that does not fit is never written. Taps are written before they act.

## Tests
With fakes: a call from Call to End on both sides, with lines as they must be; the other side does not answer; refuses; the connection is lost; End during connecting; Block (the next Call is refused by the server and the screen says so in plain words); the app goes to the background and comes back; two calls one after the other (`c` counts on, everything of the first is let go: room, microphone, timers); a reading that cannot be had; a falling sum. The release bundle test of S4.1 still holds. One run with two Node clients against the real backend and the local LiveKit of the phone command is NOT part of this slice (`--rehearse`, S4.4d2).

## Limits
- About 450 lines with tests. **Count at each commit; at 420 tell me first** with a proposal for the cut (statistics and line as their own slice is a natural one). No change in `src/` except if the runtime truly cannot be reached otherwise: then ask. No server, no `packages/shared/**`, no `package.json`, no Gradle.
- Checks, commands, scratch, one push, text (`data/pr-t039-s4-2-body.md`) as in S4.1; independent checks side by side.

Finish with a short message: head, lines, what each test proves, what each person sees and taps from Ready to the end, and **the list of what only a real phone can show**.
