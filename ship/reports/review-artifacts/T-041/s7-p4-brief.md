# T-041 S7 P4: the asker's runtime (nothing is shown)

Yaarian is a friends-first calling app. One person asks another for a practice call. The asker's thinking part (`askMachine`) and the joining (`joinPractice`) exist. This slice connects them with the server, the timers and the app's life. No screen; the switch `PRACTICE_SCREENS_ENABLED` stays off, and while it is off nothing here is even created: no request, no timer.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): the plan `ship/reports/review-artifacts/T-041/t041-s7-screens-design.md`: sections 1.1, 2.1, **3 whole**, 6 row P4, 6.1 rows P4, **10 whole**; **your own P4 list in the head of `askMachine.ts`: every point has a test here**; `pr-t041-s7-p2b-body.md`, `-p2c-body.md`; `s7-p2d-brief.md` (P2d is being built at the moment: `over` carries `silent`, a method that takes a join back); D-302, D-444, D-478. In the code: `calls/callRuntime.ts`, `CallController.ts`, `events/`, `sync/`, `session/` (what sign-out allows), `hooks/watchForeground`.

**Your folder** stays. **Branch:** new `agent/T-041-s7-p4a-ask-runtime`; first commit: the ordinary merge of `6f08f336` (P3f) and `a6dbe3f0` (P2c); merge P2d's head when I send it.

New `practice/PracticeRuntime.ts`, belonging to the session like the calls:
1. Turns every effect of the machine into a request or a timer, and every answer, event, read, `online`, `foreground` into an input. Exactly one answer for each effect that wants one. One clock that never goes back.
2. `join`: reads `GET /v1/calls/:id` first (with its repeats inside the 30 s of D-302), then `joinPractice`; false because the phone is busy: again for up to 10 s when the slot becomes free, with 1 s between, then the one "End" and `joinOver`. "End" is sent by one side only.
3. `callSlot` describes other calls only; "The call ended." on the screen counts as `talking`.
4. Leaving, and sign-out: up to 5 s for an open POST, cancel what it tells; then every timer and answer is dropped.
5. The name: from the profile at the tap, kept for the call, "Someone" as the fallback; forgotten at the end. No profile or friends are read at any end.
6. A narrow door for the screens (P7, P8): `ask(...)`, `cancel()`, `retry()`, `close()`, and one snapshot to show. No text in it, only the phase and what the text needs.
7. No log line with an id, a name, a key or a reply.

**Two slices if it passes about 380 lines** (I expect it): P4a = 1, 4, 6, 7; P4b = 2, 3, 5 with `agent/T-041-s7-p4b-ask-join`. Decide BEFORE writing the tests, and tell me in one line.
**Tests:** rows P4 in 6.1 with a stand-in server (`callFakes`, `FakeClock`): both events lost and a yes at second 3: joined before second 20; a yes after leaving: one "End"; restart and second phone: no "End", no cancel; leaving before the POST has answered; without network, then `online`; sign-out in every phase. Your simulation once with the real runtime in place of the model, if that is cheap. One deliberate fault for each promise.

Collect open cases while reading, then stop once with options and your recommendation. Checks, commands (no heredoc, no `awk` or `sed`, no variable in a redirect), texts and finish as before; the full app run once at the end.
