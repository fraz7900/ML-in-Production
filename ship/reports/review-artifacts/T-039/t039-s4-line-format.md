# T-039 S4: the reading line of the phone, version 1 (locked by the orchestrator, 2026-12-23)

The app's test screen (S4.2, `dev/harnessLine.ts`) writes these lines; the computer (S4.4d) reads them through `adb logcat`, tag `ReactNativeJS`. Both sides build against this file. A change goes only through the orchestrator.

- One line: `YHARNESS1 ` followed by one JSON object, at most 400 characters. Nothing else in `app/dev/` logs.
- Strict on both sides: an unknown field, word or type makes the line invalid. The computer drops everything that is not a valid line UNREAD: it neither shows, stores nor counts its content, only how many lines with the prefix were invalid.
- Only fixed words and numbers. Never: account, call or friendship id, handle, address, token, device name, free text.

Every line has: `v: 1`; `n`: whole number from 1, one more with each line since the app started; `t`: whole milliseconds since the app started, by a clock that never goes back; `k`: the kind.

| `k` | Further fields | When |
|---|---|---|
| `phase` | `p`: one word of the list below; `c`: call number from 1, or `null` before the first call; `why`: a fixed code or `null` | at each change |
| `reading` | `c`; `s`: whole seconds since this call was connected; `up`, `down`: transport, `{ "proto": "tcp" / "udp" / "tls", "port": 1 to 65535 }` or `null`; `bytesUp`, `bytesDown`: whole numbers, the sum over ALL candidate pairs, or `null`; `energy`: the received audio energy so far, a number of at least 0, or `null`; `mic`: `true`, `false` or `null` | every 5 s while connected, and once at the end |
| `tap` | `c`; `b`: `start`, `call`, `accept`, `hear`, `end`, `block` | when the person taps |

**Phases, in order:** `start`, `registered`, `profile`, `found`, `friends`, `warm`, `consent`, `microphone`, `ready`; then for each call `calling` or `ringing`, `connecting`, `connected`, `ended`; `blocked` after a block; `stopped` when the screen cannot go on.
**`why`:** `null` except with `ended` (`local`, `remote`, `lost`, `refused`, `missed`) and `stopped` (`pairing_ambiguous`, `not_found`, `refused`, `microphone_denied`, `signed_out`, `no_connection`, `existing_account`, `timeout`).

**Clarification (D-435, same version):** `connected` is written when this phone is connected AND the other person is in the room; `s` and the readings count from there. If the other person drops out for a moment, no new phase is written; the bytes and the energy show it.

**Clarification (D-439, same version):** `c` of a `tap` is the number of the latest call, or `null` before the first call (`start`, and the first `call`). The tap on `call` therefore carries the number of the call BEFORE; the new number begins with `calling`. The reader accepts `null` there. `c` counts the calls a person sees, one from `calling` or `ringing` to `ended`.

**Meaning for the reader:**
- `null` is "not known": neither good nor bad. A sum that falls makes that window unknown.
- A gap in `n` means lost lines. More than 3 missing in one call: the verdict is UNKNOWN, not PASS.
- `n` that begins again at 1 means that the app was started anew: the attempt ends.
- The screen writes a line for each tap BEFORE it acts on it.

Examples:
`YHARNESS1 {"v":1,"n":12,"t":48210,"k":"phase","p":"connected","c":1,"why":null}`
`YHARNESS1 {"v":1,"n":13,"t":53214,"k":"reading","c":1,"s":5,"up":{"proto":"tcp","port":17881},"down":{"proto":"tcp","port":17881},"bytesUp":40211,"bytesDown":39874,"energy":0.0132,"mic":true}`
