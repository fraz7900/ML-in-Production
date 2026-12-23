# #201 (T-039 S3, Android bridges): one more small pass, approved by the user (D-334, D-349)

You know this pull request; no read-back. Branch `agent/T-039-s3-android-bridges`, start from `05a5e06c`, new commits only.
At 05a5e06c: fresh Opus PASS (521, 522 MINOR), fresh Astra FAIL (541 MAJOR, 542 to 544 MINOR). In the main checkout: `data/reviews/pr201-astra-r2.json`, `data/reviews/pr201-opus-r4.json`; ready tests and repairs in `ship/reports/review-artifacts/T-039/pr201-opus-r4/` (`probes/runtimeEnv.probe.test.ts`, `testfix.cjs`) and `pr201-astra-r2/` (`metro.cjs`, `gate.py`).
Exactly these points, nothing else:

1. **541 / 521 (MAJOR).** The purpose of the build is read ONCE, when `nativeBridges.ts` is loaded, and that value is the limit for everything later: `const BUILD_APP_ENV = process.env.EXPO_PUBLIC_APP_ENV;` above the gate, written out literally so that Expo replaces it, and used in both places of the gate. A development bundle built without the value stays closed whatever is set later. Correct the comment: in production bundles Expo writes the value in, in development bundles it is read at run time, and that is why it is read once.
   Test: missing at load, set afterwards: a NEW call of the factory gives the unavailable parts and reaches nothing. Existing tests that change the environment load the module again; what they prove stays the same. Also show it in a real development bundle with `metro.cjs`.
2. **542.** On an abort the stream that was never handed out is taken apart in the order that leaves no line about a missing track in the phone's log: remove the track from the stream first, then stop it. Everything is still off afterwards, once each.
3. **543 / 522.** The test of the second line of defence keeps the changed environment until all its awaits are done.
4. **544 / 522.** The refusal tests again prove that a refused caller does not get the real audio queue.
5. The text of the pull request: true for all this; review rounds and passes counted; "GitHub's checks have not run on this head".

Red first, then green. Typecheck, lint, all mobile tests, `bash scripts/check.sh`; at most 2 workers. Push ONCE. Commands as in D-331: new scratch files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked git command: report the code and WAIT. No `git fetch`, no install. Finish with a short message: head, results.
