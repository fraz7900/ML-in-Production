# #201 (T-039 S3, Android bridges): fix pass 2, the last one (D-326)

Branch `agent/T-039-s3-android-bridges`, start from head `40d481bf1b590ef08f962b5063c0a1983311b7e8`. New commits only.
Fresh Opus passed this head; fresh Astra failed it with two MAJOR points. Findings: `data/reviews/pr201-astra-r1.json` (F-T-039-461 to 467) and `data/reviews/pr201-opus-r3.json` (501, 502); probes: `ship/reports/review-artifacts/T-039/pr201-astra-r1/` (all in the main checkout). Decision: D-326.

Read-back first: answer the five lines (goal; larger feature; what must not be touched; what depends on it; what you do not know) and STOP until you get an answer.

## 1. F-T-039-462 (MAJOR): one gate that nobody can walk around
Today `getAndroidAudioQueue()` and `createAndroidCapture()` can be imported and used directly, with the real library behind them, and the gate believes the environment and the platform its caller names.
- The real library bindings (audio session, permission, getUserMedia, the one queue of the app) live in one place that nothing else exports. `createAndroidAudioBridge` and `createAndroidCapture` need their dependencies as an argument and have no real defaults.
- One function decides, from values it reads itself: `__DEV__`, the platform of React Native, and the environment the build was made for (find where the app reads it; config.ts). It has no parameter for any of the three. `createAndroidDevNative(parts)` uses it; in every other case it gives the unavailable parts and loads nothing of the library.
- The second line of defence: the function that loads the library asks the same gate again and refuses.
- Tests as in the last pass: each condition removed once turns a test red; importing every exported name of these files in a release, staging, production or iOS build reaches no native call. `releaseBundle.test.ts` stays green.

## 2. F-T-039-461 (MAJOR): the 250 ms
D-326 says what the limit means: the app WAITS at most 250 ms for the last answer, counted while it runs. An answer that is already there when a paused app wakes up counts, whatever the clock says, because it is the true state read back from the phone, and nothing but this queue starts or stops the session. So the behaviour stays.
- Say this in the comment at `bounded` and at the constant, with D-326.
- Turn the reviewer's test into one that proves both halves: the answer that was there on waking counts; an answer that comes after the timer has fired in a running app does not, and changes nothing.

## 3. MINOR points
- **463:** `acquire` gives null for a track that is not live, and stops it.
- **464:** detach the stream after taking its track (`stream.release(false)`), if the installed Java code shows that this keeps the track alive (quote file and line). If you cannot show it, leave it and say so. Test with the library's real classes: the stream is released once, the track lives until `stop`.
- **466:** one listener that throws does not keep the others from hearing it. Nothing of the error is logged.
- **501:** after a native `ended`, `stop` tells nobody a second time (the one-line fix is in the Opus probes).
- **502:** the ready test for a start that fails or never answers, followed by a stop.
- **465** (older, in audioQueue.ts) and **467** (the library's own log line with a remote track id) are not part of this pass.

## Rules
- Tests first, red for the right reason, in their own commit. No sleeps; use the fake clock. No older assertion weakened; if the new signature of a function needs a change in an older test, list it with the reason.
- Nothing outside the files #201 already touches, plus one new file for the bindings if you need it. Not `callScope.ts`, `callRuntime.ts`, `liveKitMedia.ts`, `packages/shared`, no package.
- Broken copies a few side by side; list the survivors with the reason.
- Typecheck, lint and one Jest process at the same time: your files, audioQueue, liveKitMedia*, sdkMediaRoom*, callScope*, releaseBundle. Then the whole app suite once (about 25 s), then `bash scripts/check.sh`.
- **Push once.** GitHub starts no checks at the moment (D-308). PR text through a file. Finish with a message: head, results, open points.
- A command blocked by dcg is reported with its code; a blocked git command is reported and you WAIT. No `git fetch`, no deletions (own scratch only with `agent-scratch-clean`), nobody pushes to `main`.
