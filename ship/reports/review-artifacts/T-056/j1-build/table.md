# T-056 J1: finding, repair, fault, message

Head `0bc22b5ad76deae4a2b07051416c53f5d0a72fbe`. Faults: `faults.config.mjs` (`FAULT=<name>`; `OLD=1` puts in the
tests of the join `0b5284e1f`). Logs: `<name>-old*.log`, `<name>-new*.log`, `lateCut-new.log`.

## Points where the old test misses the fault (old green, new red)

| Finding | Repair | Fault | Message with the new test |
|---|---|---|---|
| 560 | the id of a real file of this person with `/x` behind it is in the list | `firstSegment` | `<id>/x: expected { status: 200 } to deeply equal { status: 404 }` |
| 561, 570 (late) | own place seen back while the 16 are still held | `backLate` (900 ms) | `expected [ { waits: false, ... } ] to deeply equal [ ... ]` (`back: false`) |
| 561, 570 (nobody waits) | goes on only when the question is in the server's queue | `nobodyWaits` | `expected { waits: false, own: { back: true } } to deeply equal { waits: true, own: { back: false } }` |
| 571 | timer absent while the file question is held, present when the second limit is asked | `timerAfterLimit` | `expected false to be true` |
| 572 | `filesStranger` with a stranger who may see the file | `strangerOpen` | `filesStranger: expected { status: 200 } to match object { status: 503 }` |

## Points where the old test turns red for the wrong reason (old red, new green or only itself red)

| Finding | Repair | Fault | Old | New |
|---|---|---|---|---|
| 562, 573 | `afterEach` cuts callers who have not left, lets go and awaits every held statement | `midFull` | 6 red | 1 red (the broken one) |
| 562, 573 | same, with a caller who has not left | `midLeaver` | 6 red | 1 red |
| 562, 573 | same, the older test of the 16 places | `midOlder` | 7 red | 1 red |
| 562, 573 | same, the server never gets full (15 places) | `neverFull` | 7 red | 2 red (the two tests that fill the server) |
| 574 | time of the cut taken in the socket's own `close` listener, `performance.now()` | `lateLook` | red: `expected 6753 to be less than 6500` | green |
| 574 (still sharp) | the bound is unchanged | `lateCut` (cut 1.7 s late) | not run | `expected 6750 to be less than 6500` |
| 600 | `onTestFinished` cuts the list of pools | `hang` | 2 red (time limit, and the test of the pools) | 1 red (time limit) |

The first version of `nobodyWaits` (`deadlineAfter(0)`) refused also a free place, so it broke the filling of the server
in old and new alike (`nobodyWaits-*.log`). It was corrected to 5 ms (`nobodyWaits2-*.log`).
