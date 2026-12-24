# T-041 S7 P5e: the open points of round 2 (the machine of the person who is asked)

Round 2 at `97c179c4`: all three PASS, 2211 fixed. Seven MINOR points: `data/reviews/t041-s7-p5c-opus-r2.json`, `-p5d-`, `-p5d2-`; probes in `ship/reports/review-artifacts/T-041/s7-p5-opus-r2/`. Decisions: plan, last part of section 10 ("After the second review").

Branch `agent/T-041-s7-p5e-open-points` from `97c179c4`, about 150 lines, past 250 tell me. First commit: the four red probes (2296 two, 2297, 2298) as failing tests. Then:
1. **2296:** `joinOver` carries `silent`: no text after a block or the person's own "End call".
2. **2297:** a refused join is tried again after a pause of 1 s, within the one 10 s; no way to a loop without a timer.
3. **2298:** after a 409 the final word that is already known counts at once, also when the read gets no answer.
4. **2299:** a block that the server refused is forgotten again; until its answer it counts. (If the machine cannot hear the answer today, name the input that P6 must send.)
5. **2301, 2302:** the missing half of the test; the random runs also notice a missing "End".
6. **2300:** the five missing points in the list for P6.
Checks, commands (**no heredoc, no `awk` or `sed`, no variable in a redirect**), text (`data/pr-t041-s7-p5e-body.md`) and finish as before. P5a2 still waits for the user's question 17 and goes on top of this.
