# T-039 S4.2c: what the reviews of the phone screens found, and the points that were left (fix pass 1)

You built S4.1, S4.2a and S4.2b. First answer with your plan in at most twelve lines and the size, then go straight on unless something does not fit. A second review (Opus) of the same screens is still running; I send its findings as soon as they are here, so work in the order below and keep commits small.

- **Base:** new branch `agent/T-039-s4-2c-fixes` from `36c7f5ff` (S4.2b), same folder. No fetch.
- **Read in the main checkout** `/home/fraz79/projects/paseo-trial-repo` (read only): `data/reviews/s4-1-astra-r1.json` (F-T-039-1081 to 1086) and `s4-2a-astra-r1.json` (1141 to 1144), with the reviewer's tests in `ship/reports/review-artifacts/T-039/s4-1-2a-astra-r1/` (take them over as red tests); D-429 in `ship/decisions.md`.

## Repair, in this order (tests first)
1. **1141:** after a Block, Call never comes back: the consent known before is thrown away when a call ends or a refusal arrives, a new read comes before Call is offered, and an answer that started earlier than the newest knowledge is ignored.
2. **1081:** the test screen talks only to `http://127.0.0.1:3000` and `ws://` on the same computer; anything else: it does not start and says so. The phone command also takes `EXPO_PUBLIC_API_URL` out of (or sets it in) the environment that Metro gets; that one line and its test in `scripts/phone-test-servers.ts` are yours.
3. **1084:** after a stop, a time limit or leaving the screen nothing new is sent: the check stands after EVERY wait and before every write.
4. **1083:** the microphone question has a limit and Try again; a late answer is ignored.
5. **1082:** exactly one other account, counted over friends, requests and the list together, also when the app is opened again.
6. **1143:** if the test screen goes away for good (unmounted, not only covered for a moment), the call ends and the microphone stops; a short remount does not end it. What the background does belongs on the list for the real phones.
7. **1142, 1144, 1085, 1086:** "Checking ..." while it is not known whether both may call, with the way out if it lasts; one poll for both parts of the screen, never two at once; the sentence "Tap Call only when both phones show Ready"; the test that nothing accepts by itself looks at what is really sent.
8. Points 4 and 5 of `s4-2b-brief.md` (a refusal that cannot get better stops at once; tests of the status line, Try again and `AppRoot` with its own screens), and the tests listed as "not tested yet" in the text of S4.2b.

## Limits
- **Count at each commit; at 430 lines tell me with a proposal** (7 and 8 are the natural second branch). No change in `src/` unless something cannot be done otherwise: then ask. No server, no `packages/shared/**`.
- For each fake that you touch: what does the real thing do, and does the fake do the same?
- Checks, commands, scratch, one push, text (`data/pr-t039-s4-2c-body.md`) as before. In the final message the table of words and taps again if a sentence changed.
