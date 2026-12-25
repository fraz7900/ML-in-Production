# Review: T-052 E9d (the last points of the deletion in the app) and one sentence of the contract, fresh Opus, a delta review of about 215 lines

Yaarian is a friends-first calling app; a person can delete the account in the app. Two rounds have looked at it; E9c passed with seven MINOR points, which this pass closes. You wrote none of it. Only these commits are judged. **Keep it narrow.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; `ship/reports/review-artifacts/T-052/e9d-brief.md`; `data/reviews/t052-e9c-opus-r2.json` (134, 141 to 146) and `t052-e0a2-opus-r2.json` (156); the contract `packages/shared/src/deletion.ts` at `0351ca8b`; the probes with a real React in `ship/reports/review-artifacts/T-052/e9c-opus-r2/` (use them again; the builder says that 8 of 55 fail because they expect the old behaviour: judge each of the 8); the builder's text `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t052-e9d-body.md`.

**Your folder** is in my message: `git switch --detach 1c13d761`, `npm run build:shared` in `projects/yaarian`. **Diffs:** E9d `da8182d6..1c13d761` (with the plain merge of the contract), new findings F-T-052-191 to 200, file `data/t052-e9d-opus-r3.json`; the contract `104babea..0351ca8b`, new findings F-T-052-201 to 203, file `data/t052-e0a4-opus-r1.json`.

**Look at**
1. Once more, and first: no deletion that nobody wanted (random orders).
2. **143:** the 30 seconds: the phone sleeps, its clock is set forward or back, the app lies in the background; does the doubt ever end wrongly, or never?
3. **144, 142, 141:** every end of the two requests with a call up, coming or going; the builder's own doubt (our 401 to another request while a call is on top and the second request gets 503).
4. **134:** what a screen reader hears when a suspension comes or goes: enough, not twice.
5. The one added draw in the test's React stand-in (the third older test): right, or does it hide something?
6. Three or four faults of your own, own cache folder each; prove that each has loaded.

**Checks:** the touched tests and their neighbours, typecheck, lint. No full app run (clean: 3562). At most 4 workers, one run at a time.
**Commands:** as in `e9c-review-brief.md` in the same folder (short plain ones; no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; a dcg block is reported and not walked around). Scratch only in `data/t052-e9d-opus-r3/` at the ROOT of your folder, without links; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. For a point that was decided and not built use the status `deferred`. No read-back: start, and finish with the verdicts, the status of the old points, new findings in one line each, what you did not verify.
