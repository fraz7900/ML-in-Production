## T-039 S4.2c: fixes to the phone test screen (fix pass 1)

Stacked on S4.2b (`agent/T-039-s4-2b-report`). Development screen only: nothing under `src/`, `packages/shared/**` or the server changes, and no package is added.

### Fixed
| Id | What a person gets now |
|---|---|
| F-T-039-1121 | After a ring that ran out, both phones offer "Call again". |
| F-T-039-1141 | After a call ends, the screen asks the server again before it offers Call; an older answer is ignored. |
| F-T-039-1061 | The restart of the command is advised only where it helps; an old sign-in says "Tap Start."; "Can't reach" points at the cable and the command. |
| F-T-039-1081 (1063) | The screen starts only against `http://127.0.0.1:3000`, and the phone command sets that address for Metro. |
| F-T-039-1084, 1083, 1062 | Pairing sends nothing after it stopped; the microphone question has a limit; a lost reply costs one round of 10 s. |
| F-T-039-1082 | Exactly one other account, counted over friends, requests and search together, also on a new start. |
| F-T-039-1143 | A test screen that is gone for good ends the call; a remount within 1 s does not. |
| F-T-039-1123 | After a lost call, one line says what to do if it happens twice. |
| F-T-039-1122 | Seconds, "I hear the other side", the phase "connected" and the readings only while the other person is in the room. |
| F-T-039-1124 | Call sits directly under the words at the top. |
| F-T-039-1142, 1144, 1085, 1086 | "Checking..." while it is not known; one poll, never two reads at once; "Tap Call only when both phones show Ready"; the no-accept test looks at what is sent. |

### Test fakes made like the real thing
- The fake room has `setPeer`; the two-phone tests put each phone in the other's room.
- The hook shim has `unmount()`, which runs effect cleanups.
- The registration test now uses the sentence the app really shows for a phone that already has an account.

### Known limits
- The app shows the same general sentence for an existing account and for a server fault, so both get the restart advice.
- A pairing that times out at the microphone question uses the general "took too long" sentence.
- Nothing ran on a real phone. What the app in the background does is for the list for the real phones.

### Checks
Typecheck and lint pass; the full mobile suite passes (165 suites, 2235 tests, 10 todo); the scripts typecheck, the Metro environment test, the two-client pairing script and `bash scripts/check.sh` pass.

### Next (S4.2d)
Tests only for the unnoticed breakages (F-T-039-1125, 1064), and points 4 and 5 of the S4.2b brief with the parts listed there as not tested.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
