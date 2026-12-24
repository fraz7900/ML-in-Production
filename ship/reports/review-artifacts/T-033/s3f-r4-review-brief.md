# T-033 S3f after the user's decision (D-457, 8a): short look at the last change

Yaarian is a friends-first calling app. S3f gives block and report a line each on chat, profile and call, and says those lines aloud to people who use a screen reader. The pass before (`33d37c8c`) added a special way of speaking for a failed block on a CALL; both reviewers found serious faults, all from that addition (F-T-033-781, 801 = 782, 802). The user decided to take it out again; 783 is corrected in the same change.

- **Object: `33d37c8c..ea0f8c39`** (branch `agent/T-033-s3f-two-lines`): app code and document +25 -28, the rest tests. For calls compare also with `988083c7`: there a failed block must speak exactly as it did then.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-033/s3f-fix3-brief.md` (what was asked), `pr-t033-s3f-body.md` beside it, D-454 and D-457 in `ship/decisions.md`; `data/reviews/t033-s3f-opus-r3.json`, `t033-s3f-astra-r2.json`, tests in `s3f-opus-r3/` and `s3f-astra-r2/`.
- **Settled, not a finding:** 725 (the first failed block on a call has no automatic announcement on iPhone) is open until calls are switched on (user, D-457). 724 is known. Tests of the earlier reviewers that demand 725 are red now and may be.

## Judge
1. 781, 782, 783, 784, 801, 802: each with its status, tried with the reproductions and in the neighbour case. 721, 722, 723 still hold.
2. Is the call's way of speaking really the one of `988083c7`, on both systems, and nothing left over from the addition?
3. **783:** a report that arrived is thanked although an older one failed; the older failure is not lost without a word. The author names a limit: if the person sends one more report about the same message from the same screen, the older failure counts as read (a rule from before). Is that said truthfully, and is it harmless?
4. Never a false "Blocked." or "Report sent.", written or spoken.
5. Tests: has a protection been lost with the replaced ones? The test shim got `unmount()`: does it do what the real renderer does?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. "status": open, fixed, not-fixed, regressed; "decision" stays null.
- Single test files, one worker (`--runInBand`), about a minute per run; no full suite (it ran: 2039 green); for a deliberate fault a Jest cache folder of its own inside your scratch.
- Change no file in place; your own files only in `data/<name>` at the root of your folder, nothing in `/tmp`; the files of others in `data/` stay unread. Your scratch stays until the orchestrator has copied it.
- The user may be testing with two phones on this computer (folder `t-039-201-review-opus`): never touch that folder, its processes, ports or the adb server.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. No commit, push, fetch or install. Nobody pushes to `main`, force-pushes or deletes it.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify.
