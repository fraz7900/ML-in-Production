# Known gaps of the tools, for the two judges of the measured call

Version `0e59cda3`. This page goes with `docs/phone-run-rules.md` and changes no rule. "The table" is what `--show` prints, "the file" is the record file. Times are seconds since the start; a line happened between its `at.from` and `at.to`.

## A. These can make a bad call LOOK good: check by hand

**With each of these faults the table can still say "overall: PASS".** Do every check for both phones. "The tap" is the entry in `phones[].lines[]` with `line.k: "tap"` and `line.b: "end"` or `"block"`; only one phone has it. Readings have `line.k: "reading"`; `line.c` is the number of the call.

1. **A phone's clock was set back unseen (1681).** Row "clock" says "drifted: no": nothing to do. "drifted: YES": compare every two entries of that phone's `clock.samples[]`, not only neighbours. Their `phoneAhead` ranges must overlap, or miss each other by at most 0.0005 s per second between their `at` (ordinary drift). **A larger miss: every rule that hangs on that phone's times is NOT KNOWN.**
2. **A wrong route just before End (1682).** The row "transport" can leave out the last reading. In the last three readings of the long call, `line.up` and `line.down` must be `tcp`, port `17881`. **Another value with `at.to` before the tap's `at.from`: rule 2 FAIL. If its time overlaps the tap: NOT KNOWN.**
3. **"Last readings before the tap" may include one from after the tap (1683).** For End and for Block, take the last two readings of that call with `at.to` before the tap's `at.from`. `line.bytesUp` and `line.bytesDown` must both have risen. **One stood still: the connection may have been dead already, do not pass rule 5 (End) or 6 (Block). A value is `null`, or fewer than two such readings: NOT KNOWN.** `line.energy` may stand still only because the other person was silent. The row's words "did not rise" count even without a "!!" (1921).
4. **The last look at the microphone may be older than 5 s (1684).** For End and for Block, take the last entry of `dumps[]` whose `to` is not after the tap's `at.from`. The tap's `at.to` minus that dump's `from` must be at most 5.0, and `recording` must be `"yes"`. **More than 5.0: rule 5 or 6 is NOT KNOWN.**
5. **The app started again (1687).** `line.n` must always go up, and `line.n: 1` may come only once per phone. **If not: rule 0 FAIL.**
6. **Nobody looked at the beginning (1686).** The first entry of `dumps[]` must have `from` near 0. **If it starts later: rule 7 is NOT KNOWN for the time before.**
7. **Block counted for the wrong call (1802).** The whole file must have exactly one tap `"block"`, in the last call. A line with `line.p: "blocked"` must have that call's `line.c`. The last entry of `server.changes[]` must say `blockStands: true`. **If not: rule 6 is NOT KNOWN.**
8. **A "!!" line together with "overall: PASS"**, for example no new sound in the last minute. The hint does not count such a line. **Believe the "!!" line and do not pass that rule.**

## B. These can spoil a run, but you can see it

- **The button "I hear the other side" comes back at 4:00, too early, and only once.** Tapped too early, the table says 'an "I hear" tap with sound is missing in the first or the last minute': repeat the run. Tell both people beforehand: **wait for 4:30**.
- **Rule 7 may say FAIL in a good run when lines were lost**, after a ring that nobody answered (1922) or with a short extra call (1924). If row 0 shows lines lost just there, write NOT KNOWN, not FAIL.
- "not clear" beside "microphone on in 0" (1923): a line is missing; read the dumps, otherwise NOT KNOWN. "outside them: -3" (1926): lost lines were counted twice. "did not rise" beside "fewer than two" (1925): NOT KNOWN.
- **After Block (1542, 1523, 1543)** the phone may say "The block did not arrive" although it can still arrive, or offer a new call too early. Tap nothing. The table's row "Server" shows whether the block stands.
- "This attempt does not count": repeat it. The time given for the clock change may be a little early (1685).

## C. These do not matter for judging

- **Tidying up afterwards (1341, 1344, 1445, 1463, 1761, 1762, 1763).** The program may say too early that everything is stopped, leave a test database behind, or remove another program's port mapping on the phone. The record is already closed then. For the next start: unplug both phones once, and use no other phone tool at the same time.
- Tests and rare faults in the test app (1764, 1803 to 1809). Only 1804 can be seen: a reading of call 1 that stands after "connected" of call 2 came late; leave it out.

*Each check in A was tried on a made-up record with the fault and on a good one, and told them apart. No record came from real phones.*
