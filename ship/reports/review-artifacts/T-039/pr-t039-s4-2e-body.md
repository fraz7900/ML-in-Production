## T-039 S4.2e: the last narrow pass of the phone screens

Stacked on S4.2d (`agent/T-039-s4-2d-tests`). Development screen only: nothing under `src/`, `packages/shared/**` or the server changes, and no package is added. The line format is unchanged.

### Fixed
| Id | What changes |
|---|---|
| F-T-039-1141 | A Block counts from the tap: no Call while it is on its way or after it; reads that began before are thrown away. If it fails, the server is asked again first. |
| F-T-039-1144 | The consent read is cancelled after 15 s and the next one starts only when it has come back. |
| F-T-039-1261, 1241 | One call has one number from calling or ringing to ended; End on this side is `local`; the last reading is written. |
| F-T-039-1262, 1243 | A short absence of the other person writes no new phase; readings go on. |
| F-T-039-1263 | Any other answer or error starts the count of refusals anew. |
| F-T-039-1264, 1245 | A statistics entry that cannot be read gives `null`; no error of a reading leaves the report. |
| F-T-039-1265 | The session's own teardown writes no tap. |
| F-T-039-1266, 1242 | From 4:00 the hear button is offered again: "Still hearing the other side? Tap once more." |
| F-T-039-1267 | The configuration error names no address. |
| F-T-039-1246 | Tests for the values of a reading, for the screen reporting its calls, for a failed Start and for an older consent answer. |
| F-T-039-1247 | The wiring test unmounts its screen, so the file also ends when it runs alone. |
| F-T-039-1248 | The table below. |

F-T-039-1244: no change in the app. By D-439, `c` of a tap is the number of the latest call, or `null` before the first.

### For a reviewer's own test fake
The consent read now goes through `api.send` (so that it can be cancelled). A two-phone fake has to answer `.../call-consent` there.

### What the person does and sees, from the first Start to Block

**Before you begin:** Bluetooth off, no headset, Wi-Fi on. Put the two phones in two different rooms. Keep the test screen open on both. The command on the computer opens it and tells you what to do with the cables.

Call the phones **A** (the one that calls) and **B** (the one that answers).

| Step | Phone | The screen says | You tap |
|---|---|---|---|
| 1 | A and B | "Phone test" and a sentence that starts "I am 18 or older and accept the terms." | **Start** |
| 2 | A and B | "Setting up this phone…", "Looking for the other phone. Tap Start on it.", "Connecting the two phones…", "Sending one message…", "Allowing calls…" | Nothing. Wait. |
| 3 | A and B | "Allow the microphone when asked." and Android's own question | The answer that allows it |
| 4 | A and B | "Checking that both phones may call…", then "Ready. Tap Call only when both phones show Ready. …" | Nothing until **both** say Ready |
| 5 | A | "Ready. …" | **Call** |
| 6 | A | "Calling…", then "Ringing Your friend…" | Nothing |
| 7 | B | "Your friend is calling you" | **Accept** (not Decline, Report or Block) |
| 8 | A and B | "Connecting…", then "On a call with Your friend" and a clock | Talk and listen |
| 9 | A and B, in the first minute | The button **I hear the other side** | Tap it once you hear the other phone. It then says "Noted." |
| 10 | A and B, from 4:00 on the clock | "Still hearing the other side? Tap once more." | **I hear the other side** again, if you still do |
| 11 | A, at about 5:10 | The call screen | **End call** |
| 12 | A and B | "The call ended." | **Close** |
| 13 | A | "Ready. …" and **Call again** | **Call again** |
| 14 | B | "Your friend is calling you" | **Accept** |
| 15 | B, once the clock runs on both | The call screen | **Block** |
| 16 | B | "This call can't continue." | **Close** |
| 17 | A | "The call ended." | **Close** |
| 18 | A and B | "These two phones may not call each other any more. …" and no Call button | Nothing. **This is the good end.** |

For a new test afterwards: on the computer, stop the command and start it again.

**Other things you may see, and what they mean**

| The screen says | What it means | What you do |
|---|---|---|
| "Your friend is not connected. Waiting…" | The other phone dropped out for a moment | Wait. The clock comes back if it returns. |
| "Your friend is not connected. The call ended." | It did not come back | Tap **Close**. Write it down. |
| "The call lost its connection." on one phone, "The call ended." on the other | The first phone lost the connection | Tap **Close** on both. Write it down. |
| "If this happens twice, close the app and open it again." (under Call, only on the phone that lost the connection) | The call before was lost | If it happens a second time, close the app and open it again. |
| The call screen closes by itself while ringing, and Call again appears | Nobody tapped Accept in time | Tap **Call again** and accept sooner. |
| "The call was declined." or "The call was cancelled." | Decline or Cancel was tapped | Tap **Close** if it is shown, then **Call again**. |
| "Still checking. Check the cable and that the command is still running on the computer." | The phone cannot ask the computer | Check both of these. |
| A sentence before Ready that says setting up stopped, or "Can't reach Yaarian…", or "This is a new run. Tap Start." | Setting up did not finish | Do what the sentence says. |
| Any other sentence | Not expected | Write it down and tell whoever runs the computer. |

### Tests
One test runs six calls with the app's own `CallController` (good call with a short drop, End by the other side, no answer, lost connection, session teardown) and a second one a Block; both compare all lines of both phones with lists written by hand from the format.

### Checks
Typecheck and lint pass; the full mobile suite passes (166 suites, 2253 tests, 10 todo); the scripts typecheck, the two-client pairing script and `bash scripts/check.sh` pass.

### Not tested
The app in the background; the kept room and microphone track; anything on a real phone. The table was written from the screen's code and its tests, not read off a phone.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
