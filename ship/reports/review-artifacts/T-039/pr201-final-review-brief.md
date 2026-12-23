# #201 (T-039 S3, Android audio bridges): final fresh review at 05a5e06c

**Read-back first (D-283).** Answer these five lines, then STOP until the orchestrator replies:
goal; the larger feature; what must not be touched; what depends on this; what you do not know.

- Head `05a5e06cf4181ace64bb90b37449f7bcdb3f56c0` (already checked out, packages installed, shared code built). Base `origin/main` (8b8ba26e).
- The last pass is `40d481bf..05a5e06c` (two commits). Review those line by line, and judge whether the whole PR can be merged.
- Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. Read: `docs/project-map.md`; `PROJECT.md`; `docs/review-protocol.md`; D-272, D-307, D-326 in `ship/decisions.md`; the brief of the pass `ship/reports/review-artifacts/T-039/pr201-fix2-brief.md`; earlier findings `data/reviews/pr201-astra-r1.json` (461 to 467) and `data/reviews/pr201-opus-r3.json` (501, 502), with probes in `ship/reports/review-artifacts/T-039/pr201-astra-r1/`.
- The PR is one piece by D-304; its size is not a finding.

## Judge these, each with your own test
1. **F-T-039-462:** is there still a way to reach the real microphone or the real audio session without the one gate? Try every exported name of `nativeBridges.ts`, `androidAudioBridge.ts` and `androidCapture.ts` in: a release build, staging, production, a missing, empty or unknown environment, and iOS. Is `process.env.EXPO_PUBLIC_APP_ENV` still replaced by Expo in the form it is written? Does a changed environment after the first load open anything?
2. **F-T-039-461 and D-326:** the orchestrator changed the rule after a finding. **Judge the new wording itself, not only whether the code follows it.** Can an answer that is already there when a paused app wakes up leave a microphone or an audio session on that the app believes is off, or the other way round? If the wording is unsafe, that is a finding against D-326.
3. **463, 464, 466, 501, 502:** fixed, and does each new test fail when its fix is taken out? For 464, check in the installed library that releasing the stream does not end the track in use, and that nothing is left on after `stop()`.
4. Were tests weakened or removed? `nativeBridges.test.ts` was rewritten for the function without parameters: compare what it proved before and after.
5. Is anything new broken by the pass?

Known and not to be repeated: F-T-039-465 and 467 (backlog), 443 (S5), and "nothing is measured on a phone yet" (T-039 S4). `NATIVE_CAPTURE_ENABLED` stays false.

## Rules
- Severity and classes as in `docs/review-protocol.md`: BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`.
- Change no file of the PR in place. Scratch only in this folder's git-ignored `data/`. Mutations only on copies there.
- No commit, push, fetch, install, `sudo`, deletion outside your own scratch, or write outside this folder. At most 2 test workers.
- If dcg blocks a command: do not work around it. Report the code and the command, and wait.
- GitHub checks are stopped for a billing reason (D-308, D-315). Say that they did not run; it is not a finding.
- No private data to any outside service.
- Result as JSON: `{"summary": "...", "findings": [{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: the verdict, the findings, what you ran, what you did not verify.
