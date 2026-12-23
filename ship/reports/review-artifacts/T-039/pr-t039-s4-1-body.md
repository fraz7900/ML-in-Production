## T-039 S4.1: the phone test screen, part 1: how it is reached and how two phones become friends

After one Start tap on each of two test phones they are friends, warmed up, with mutual call consent and the microphone allowed. No call yet (S4.2). Nothing of it is in a release build.

- **Entry:** `index.ts` requires `dev/CallHarness` only if `__DEV__` and `EXPO_PUBLIC_CALL_HARNESS=1`. A test builds Metro's graph of the real `index.ts`: nothing of `dev/` with `dev: false`, present with `dev: true`.
- **Shipped code:** `AppRoot` takes an optional `screens`; the defaults are today's screens.
- **`dev/pairing.ts`:** every step reads the server's state before acting and repeats until done (3 s apart, 5 minutes per step). More than one other account stops it.
- **Phone command:** Metro now also gets `EXPO_PUBLIC_APP_ENV=development`. Without it the Android microphone and audio bridges stay off.

**What `SignedInApp` does that the harness screen does not:** the event socket (and with it events, the refresh when it reconnects and `onOnline`), `CallLayer` and the call runtime, the box for failed blocks and reports, the tabs, chat and sign-out. Pairing needs none of these, because it asks the server again and again. It keeps the session's own client (a 401 brings Start back), the storage notice and, through `AppRoot`, renewal on return to the foreground. S4.2 adds the event socket, the call runtime, its refresh on return and `CallLayer` with no friend names, through the same modules.

**Run by hand:** `npx tsx scripts/e2e-harness-pairing.ts` (two Node clients against the real backend, with the phone command's settings). It is not part of `test:e2e`, since `package.json` does not change here.

Not verified: anything on a real phone, including plain `http://` and `ws://` over `adb reverse` in the installed development build.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
