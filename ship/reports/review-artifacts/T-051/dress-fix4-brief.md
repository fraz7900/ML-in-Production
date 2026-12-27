# Narrow pass (D-269): one lost message, one short wait (T-051, F-T-051-761, 762). VERY SMALL

Branch `agent/T-051-dress-fixes2`, from `b07e5ae7fdc798d7aa24ad4e42049eb51bca21c8`. Round 2, Astra (T-051.81, evidence `dress-fix3-s/`): everything of round 1 and 760 are repaired; two things are left. Same limits as before; scratch `data/dress-fix4/`, own database `yaarian_dressfix4_test`, dropped at the end by its full name. No read-back: start at once.

Only what stands here. No other line, no product code.

- **761 (MAJOR, regression), `src/talk/accept-beside.test.ts`, `behind`.** When the second one waits for the WRONG lock, `park` looks for 10 s, the first one's yes gives up after 3 s with 503, and the `catch` then says "not run" with `waits: []`: red, but what was seen is lost. The way out is meant only for a closing that never came to a lock of this test. So: take it only when nothing at all was seen waiting; when something was seen, the error of `park` ("expected …; last saw …") must come through. Astra's fault (`talk.mjs`, `exclusive`): before: `waits: []`, "not run"; after: red with `last saw ["advisory"]`, for cancel and decline.
- **762 (MINOR), `src/upgrade.test.ts`, "answers an ordinary refused …".** Before, there were 300 ms between the first answer and the second request as well, so a timer left behind by the first answer (cut after 500 ms) was seen. Put that pause back, before the second write. Astra's fault (`compare.mjs`, `http500`): green at b07e5ae7, red after. The same for the first answer in "opens a real WebSocket on a connection …", when it had that pause at `faa74ed4`.
- 763 (305 ms pass a limit of 300 ms) stays: that is what counting turns means. Say so in one short sentence of the comment at `within`: the limit is counted in turns, so it may be a little longer on the clock.

Run: the two faults before and after; the unchanged proofs `after-astra-reuse`, `after-opus-left_timer`, `after-opus-none-stall` and `wrong-wait-accept-beside` once more; the whole of `src/talk/accept-beside.test.ts` twice side by side and `src/upgrade.test.ts` once; typecheck, lint. At most two workers.

One commit with your trailer, push, no pull request. Report the full head, the table, the counts; leave the scratch until I have copied it.
