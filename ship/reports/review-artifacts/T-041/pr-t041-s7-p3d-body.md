T-041 S7 P3d: the asker's machine, fix pass 1, behaviour

On top of P3c (`3a3ff4c1`). First commit: the reviewer's reproductions as failing tests (21 of 21 red). Second: the fixes. No screen is mounted; `PRACTICE_SCREENS_ENABLED` stays `false`.

## Fixed

| Finding | What the machine does now |
|---|---|
| 2161 (MAJOR) | Every id of every list, reply and event is remembered, also while leaving. `before` is taken when the tap's first POST goes out. |
| 2151 (MAJOR) | `joinOver` (was `joinRefused`): over, never connected, for any reason; usual ending, no `endCall`. With neither word, a timer `join` of 25 s ends it and sends `endCall` once. |
| 2152 | No second `join` for a request. |
| 2162 | After `endCall` the machine stays in `leaving` until the input `ended`; a new tap waits. |
| 2163 | `failed` of a read or a cancel carries `requestId`. |
| 2153 | `online` / `foreground` while something hangs: if it fails for no answer, it goes out again at once. |
| 2141 | After a POST without an answer, two 503 or a 429 lead to the list. |
| 2142 | A request known to have ended gets the usual ending, not "not sent". |
| 2144 | The 6 a minute are counted by timers (`quota0` to `quota5`), not by the clock. A tap held by the limit tries again every 10 s. |
| 2164 | A waiting tap has `offline` set while the old request's last try got no answer. |

## For P4 (the one list comes with P3e)

- `joinPractice` returns true, then gives exactly one of `joined` (connected) or `joinOver`. Before `joinOver` the call controller has sent "End" itself where one is needed.
- Each `endCall` gets exactly one `ended`: at 200, at 503, or after 10 s without an answer.
- `failed` of `readOne` / `cancelRequest` carries that effect's `requestId`.
- Timers `join`, `quota0` to `quota5`: like the others, one per name.

## Existing tests changed, because the rule changed

- `askWaiting`: "waits again when the phone turns busy before the join is done" now says that no second join is sent (2152).
- `askWaiting`: `joinRefused` is renamed `joinOver` (2151); two read failures carry `requestId` (2163); the join assertion looks at the `join` effect only, since the timer comes with it.
- `askMachine`: "the limit holds across taps" frees a place by `quota0` before the retry (2144).
- `askLeaving`: one effect count is 3 instead of 2 (the quota timer).

## Checks

Ask and surface tests 95 passed; typecheck, lint and `scripts/check.sh` pass; 25 deliberate faults each turn a test red. No full app run (once, at P3e's head). No backend suite.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
