# T-041 S5c2 after fix pass 1: the four seconds (short second look)

Yaarian is a friends-first calling app. When a person blocks somebody, the block must never wait long for the server's own repair of a call room. So a repair of a live call starts no new request to LiveKit later than about 4 seconds after it took the call's row. First round at `128515d0`: Opus PASS, Astra FAIL (F-T-041-1361, 1362 MAJOR; 1363, 1364 MINOR). One small fix pass followed.

- **Object: `128515d0..ffc40030`** (branch `agent/T-041-s5c2-held-row`), about 140 lines, the code only in `services/backend/src/rooms/media.ts`. CRITICAL area. What was in `128515d0` is not under review again, unless this change broke it.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-041/`: `s5c2-fix1-brief.md` (what was asked), `pr-t041-s5c2-body.md` (what was done), `t041-s5-design.md` section 5; `data/reviews/t041-s5c2-astra-r1.json`, `t041-s5c2-opus-r1.json`; tests in `s5c2-astra-r1/` (above all `timing.test.ts`) and `s5c2-opus-r1/`.

## Judge
1. **1361, 1362, 1363: fixed?** Each again with its status. 1364 (a token request for the pair's old call can hold up a block for about 7 s) stays as a known limit by my decision: is it named truthfully?
2. **Is the question really asked for EVERY request of a clean-up or repair of a live call,** after the signing and with nothing awaited before the request goes out: probe, remove, list, delete, the confirming look? Is there a path to LiveKit under this row lock that does not get the question?
3. **`HeldTooLong` on its way:** never swallowed as "the room is gone" or as an ordinary failure; it pauses 5 s and counts no attempt, on both paths (repair and pending creation); for an ended call nothing changed; other users of `probe` and `close` (token, join check, room sweep) are unchanged.
4. **The reserve of 0.5 s:** is the sum right in the worst allowed case, with a request already on its way? Is "about 4 seconds" true in design, README and comments?
5. Do the tests at both sides of the limit notice a limit that is 0.5 s too high, and the question asked too early?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. "status": open, fixed, not-fixed, regressed; "decision" stays null. GitHub checks are stopped for a billing reason; not a finding.
- Change no file in place; your own files only in `data/<name>` at the root of your folder, nothing in `/tmp`; the files of others in `data/` stay unread; your scratch stays until the orchestrator has copied it. Single test files, one worker, `--fsModuleCache=false` for a deliberate fault; no full suite (it ran: 1847 green, end-to-end green). Only the local test database with a schema of your own (`isolatedDatabase`), stand-ins for LiveKit; start, stop or change no container.
- The user may be testing with two phones on this computer (folder `t-039-201-review-opus`): never touch it.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. No commit, push, fetch or install. Nobody pushes to `main`, force-pushes or deletes it.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify.
