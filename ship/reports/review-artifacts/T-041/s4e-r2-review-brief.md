# T-041 S4e (what the app says when the other person is not in the call): second review at 5c6cf724

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `5c6cf724`, checked out; packages installed, shared code built. **Your object is `8b8ba26e..5c6cf724`** (base `origin/main`), above all the new part `1761dbf9..5c6cf724`. App only. The first review (fresh Opus, FAIL: 781 MAJOR, 782 to 786) is `data/reviews/s4e-opus-r1.json`, its files `s4e-opus-r1/`, the brief of the pass `s4e-fix1-brief.md`. Judge first whether 781 is closed for every answer and path, then points 1 to 7 as samples of what the first review found right. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`; D-300, D-302, D-344 in `ship/decisions.md`; in `ship/reports/review-artifacts/T-041/`: the design `t041-s4-rooms.md`, sections 4.4, 10, 11 and the S4e tests in 8; the brief `s4e-brief.md`; the text `pr-s4e-body.md`.
- Settled after the brief: the 20 s run from the moment X was first absent, cover both waiting texts, and start again after our own reconnect; our own hang-up never shows the text about X.

## Judge
1. **The words at the right time:** each text of D-302; X already there when we connect (the library fires no event for that); X arrives or leaves while we are still connecting or publishing; X on two devices at once; X gone for just under and over 2 s, several times.
2. **Privacy (the most important point):** can a person tell from any text, its time or its order whether X hung up, blocked them, was suspended, or lost the connection? A block after 1 s and a hang-up must look the same. With a real server, could the room be closed or our phone be removed before the event about the end arrives, and does the text then differ between a block and a hang-up?
3. **Who counts as X:** only the other person of this call? Could our own second connection, or somebody else in the room, count?
4. **Timers and listeners:** all gone after every kind of end; no text changes after the end; nothing piles up over many calls.
5. **Nothing else changed:** connecting, publishing, mute, routes, lost connection, evidence for the phone test. The live region in `CallOverlay.tsx` (outside the design's file list): right, and does it read out too much?
6. The author's open point 1 (the third text can be missed when LiveKit removes our phone before the event arrives): how likely by the code of server and library, and is the shown text acceptable?
7. Do tests fail when their line is taken out (samples)? Is the text of the pull request true?

Known: calls are off (`NATIVE_CAPTURE_ENABLED` and the call switches are false); the server's loop (S4d) is another branch; PR #201 changes one comment in `sdkMediaRoom.ts`.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.

Known and not to be repeated: the two older places of D-345 (event cause, texts while ringing) belong to S5.
