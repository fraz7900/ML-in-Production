## T-039 S4.2a: the call on the phone test screen

**A change beside a safety switch:** `callRuntimeFor` takes an optional `captureEnabled`. Absent, it stays `NATIVE_CAPTURE_ENABLED`, which is `false`; no switch constant changes. Nothing else in `src/` or `App.tsx` passes it (a test searches), only the development test screen in `dev/` does, and the Android bridges still check `__DEV__`, the environment and the platform themselves.

Stacked on S4.1. After Start and pairing, one person taps Call, the other taps Accept on the app's own call screen.

- `dev/harnessNative.ts`: the real Android parts; LiveKit is loaded before the first call.
- `dev/HarnessCall.tsx`: makes the session's call runtime first, so `CallLayer` shows the same one; event socket; Call and Call again; in the call screen one row with a clock and "I hear the other side", and the box for a failed block. No friend names, so the screen says "Your friend". Return to the foreground is `CallLayer`'s own refresh.
- `dev/callPanel.ts`: Call is offered only when the server says both allow calls; after a block it says so instead.
- Nothing in `dev/` accepts a call by itself.

Not here: the statistics and the report line (S4.2b); a permanent refusal stopping pairing early, and a test for the pairing screen's status line, Try again and `AppRoot` with its own screens (both S4.2b). "I hear the other side" only shows "Noted." until S4.2b writes it.

To check on real phones: everything the fakes stand for (sound, earpiece, permission, `http`/`ws` over `adb reverse`), whether End stays visible and reachable on a small screen, and what the screen lock, the ear sensor and going to the background do to a call. The app does nothing about the lock or the sensor today.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
