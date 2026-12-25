# Review: T-053 S2a3 (fix pass for the screen of a suspended person), fresh Opus, round 2, a delta review

Yaarian is a friends-first calling app. A suspended or banned person sees one screen. Round 1 failed it on F-T-053-151 (on Android the warning before signing out was not said). This is the check of the fix commits only. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; `data/reviews/t053-s2a2-opus-r1.json` and `t053-s2a-opus-r1.json`; under `ship/reports/review-artifacts/T-053/`: `s2a-fix-brief.md` (what was asked), `s2a-opus-r1/` (probes and faults of round 1); the builder's text `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t053-s2a3-body.md` (claims to be checked).

**Diff:** `054c3a05efc4e023645dd7f682419c94186f2292..54abbd56758e77d96ae4673aebb5fae384eb9c5c`. **Your folder** is in my message: `git switch --detach 54abbd56`, `npm run build:shared` in `projects/yaarian`.

**Status of the old points:** 151, 152, 153, 137, 138 (at least the three faults named in the brief). New findings: F-T-053-161 to 175. Not in this pass, no finding: 136, 154, 131, the old test points of 109.

**Look hardest at**
1. **`Notice` in `ui/kit.tsx`, which the whole app uses:** an empty live line now has `accessible={false}`, and loses it in the moment the words come. Does React Native (the version in the lockfile; read its source for Android, old and new architecture) still announce the words then, or does a view that was not accessible until now make the live region dumb, which would break 151 and every other live notice in the app? Which screens are reached? This is the one point that could make the pass worse than before.
2. **Signing out:** can any tap, focus or key press sign a person out who has not had the warning; double tap, "Cancel" and "Sign out" again quickly, a clock set back or forward, the answer to a question arriving between the two steps.
3. **`authController`:** the new numbering of questions, tried with random orders of question, answer, failure, 403, return to the app, another account: never open while the newest answer the server gave says suspended; never stay shut after a newer "active"; no endless questions.
4. **"Check again":** busy ends in every case (answer, failure, sign-out meanwhile, the screen gone), and nothing is said twice or for nobody.
5. **Two existing tests were changed** beyond the brief ("Yes, sign out"; a clock without double taps): is anything asserted before now lost?
6. Faults of your own in what is new, an own cache folder for each.

**Checks:** the two suspended files and their neighbours, session, client, the screens that use a live `Notice`; typecheck, lint. No full run (clean: 3290).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. One test run at a time. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-s2a3-opus-r2/` at the ROOT of your folder; leave it until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Rate as if somebody were suspended today. Result file `data/t053-s2a3-opus-r2.json` in the form of round 1. Do not stop for a read-back: start, and finish with the verdict, the status of the old points, new findings in one line each, your answers, what you did not verify.
