# T-039 S4.4d1 v2: first a PLAN for a simpler verdict, no code (D-443)

Two reviews of your verdict (`44544cf3`) found 13 MAJOR and 15 MINOR points: `data/reviews/s4-4d1-opus-r2.json` (F-T-039-1281 to 1292, 1120) and `s4-4d1-astra-r1.json` (1301 to 1316), with tests in `ship/reports/review-artifacts/T-039/s4-4d1-opus-r2/` and `s4-4d1-astra-r1/` (main checkout, read only). That is not carelessness in single lines: two roots run through most of them, and patching would go on for ever.

**Nothing waits for this:** the first session with the phones is by ear and does not use the verdict (D-443). So take the time to make it simple.

## The two roots
1. **A time is an interval, not a number.** A tap, an end, a dump and a reading are each known only between two moments. A rule is PASS only if it holds for every moment inside the intervals, FAIL only if it is broken for every moment, otherwise UNKNOWN. (1282, 1289, 1304, 1305, 1308, 1309, 1311, 1312, 1315)
2. **Each fact stands by itself, and the facts are joined in one place.** FAIL beats UNKNOWN beats PASS; a missing phone, call or dump makes exactly the facts that need it UNKNOWN; no fact is proven by the absence of a question. (1281, 1283 to 1286, 1290, 1306, 1307, 1310, 1313)

## My rulings
- **Clock (1308):** part 2 supplies, for each line, the computer's time as an interval (from the time stamp of Android's log and a measured difference between the two clocks, with its error). The verdict only takes intervals; it never guesses the delay from the lines.
- **Talking (1312, 1287)** lasts from the later `connected` to the first End or Block tap; each phone at least 298 s connected until that tap, the longest at least 300 s.
- **Windows of bytes (1304, 1305, 1311, 1315):** the phone's milliseconds count, not whole seconds or slots; the first and the last 15 s belong to it; known neighbours may prove growth across a null.
- **"I hear" (1282, 1292):** a tap is judged by the first reading at or after it; if the call ended before one came, by the growth in the 60 s before it. One good tap in the first and one in the last minute is enough; further taps never spoil anything. The energy must have grown in the 60 s before the last one.
- **End and Block (1281, 1286, 1306, 1307, 1309):** two different calls, in order, numbers for each phone; before the tap the microphone was shown ON; `local` on the phone that tapped, `remote` on the other; "still off after 10 s" counts from `ended` on each phone.
- **Android's text (1301 to 1303):** the ACTUAL mode counts; an empty list is proven only by the line after it; an active recording without a name is "not known".
- **The reader (1314, 1316, 1244):** 400 characters before trimming; a name twice in one line is invalid; out of order is "not known", only a new n = 1 is a restart; `c: null` is allowed in a tap (D-439).

## What I want now
A plan in at most 40 lines, in `data/s4-4d1-v2-plan.md` in your folder: the few types (interval, fact, joined verdict), the list of facts per rule in a table (fact, what proves it, what refutes it, otherwise UNKNOWN), what of the old code stays, how the points of both lists become tests in ONE table of cases, the order in which it is built, and the size (goal: the verdict shorter than today's 307 lines; readers' fix about 120 lines with tests as its own first commit). Say plainly if a rule of the design cannot be proven this way, or costs more than it is worth: a rule less is better than a rule that lies.

Then STOP and wait for my answer. No code yet. Rules for commands and scratch as before.
