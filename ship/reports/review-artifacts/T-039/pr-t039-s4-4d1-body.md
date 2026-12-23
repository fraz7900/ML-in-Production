## T-039 S4.4d, part 1b: the verdict of the two-phone run

Stacked on `agent/T-039-s4-4d1-reading` (part 1a). Development tooling: pure logic, it starts nothing and talks to no phone. Nothing calls it yet; part 2 feeds it.

- `scripts/phone-verdict.ts`, `scripts/phone-verdict-call.ts`: the rules of harness design section 4 for one 5-minute call, its End and a second call with Block. PASS, FAIL or UNKNOWN, one sentence per rule. A missing input is UNKNOWN.

### Fix pass 1: never PASS for something that was not shown
- F-T-039-1111, 1114: a tap counts only while its call is connected on that phone; End and Block are proven only on a live call; the "I hear" taps lie in the first and the last minute of the call.
- F-T-039-1112: the run names its proof. Two phones: two records. Tone peer: one record and the peer's two levels; counting must be at least twice silence. Without them, UNKNOWN.
- F-T-039-1113: all phases of a call are read. Connected twice or `lost` is FAIL; any other disorder is UNKNOWN.
- F-T-039-1115, 1117: a dump has a start and an end. "Still on" counts from the start, "off" from the end. On again after off is FAIL; more than 2.5 s without a clear dump between tap and 10 s is UNKNOWN.
- F-T-039-1116: each phone needs 298 s, as one may join a second or two later. A tap before that is UNKNOWN with what to do; lost, or ended without a tap, is FAIL.
- F-T-039-1118: received energy must have grown, and be above nothing by each "I hear" tap; `mic: false` is FAIL, `null` UNKNOWN.
- F-T-039-1104, 1119, 1120: sentences and missing tests.

### What part 2 must supply
`proof`; for the tone peer `peer.counting` and `peer.silent`; for each dump the computer's time when its reading began and ended; what the server says.

### Where it differs on purpose from the reviewer's model
- 298 s on each phone, the model asks 300.
- A dump that began before the tenth second after a call and saw the microphone on is not "on after 10 s" (1 of 27,000 damaged runs).

### Limits
- The energy and the peer's levels have not been seen from a real run; "above nothing by the tap" rests on the count starting at zero with each call.
- A tone peer run is judged with its End and Block tapped on the phone.
- A line is stamped when it reaches the computer, so a tap is placed by the fastest line of that phone. End and Block must show within 4.5 s.
- The audio answers have not been compared with a dump of a real phone (see part 1a).

### Checks
Scripts type check, `npm run typecheck`, `npm run lint`, the script tests of both parts, the phone tests in `apps/mobile` (21), `bash scripts/check.sh`. The reviewer's 12 red tests are green; its model, adapted to the new dump, on 27,000 damaged and 24,000 healthy runs: no healthy run is FAIL or UNKNOWN. 83 protections of both parts taken out one at a time in a copy: each turns a test red.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
