# j5d: one line of a test's clean-up, so that GitHub's check of #212 goes green (T-051)

Branch `agent/T-051-j5c-all`, start `b7ad045f8461a63cf2d5a1bc76cc241a73854a31` (pull request #212; both reviews PASS there). One file, about five lines: `projects/yaarian/scripts/phone-test-gaps.test.ts`. No product code.

**What happened:** GitHub's `yaarian` check failed at this head with one red case of the app's suite: `phoneCallTest.test.ts` runs `phone-test-gaps.test.ts`, and there "never stops a LiveKit that this run did not begin" and "notes the owner just before compose, and a start by hand clears it" are red. Here all are green.

**The cause (measured by me):** line 42 restores the environment with `process.env = { ...savedEnv }`. That puts a plain object in the place of the real environment. `beforeEach` of the second and later cases then writes PATH, FAKE_DIR and PHONE_TEST_LOCK_FILE into the plain object only. The Node of GitHub's runner (24.24.0; here 24.21.0) hands a child without an `env` option the REAL environment, which still points to the folder of the first case, already removed; so the script cannot open its lock file and ends at once. The stand-in `T-051/j5d/native-env.cjs` beside this file imitates that Node: with it exactly the same two cases are red here, and case 2 takes 2.1 s instead of 3.2 s, as on GitHub. Case 2 stays green there for a wrong reason: its stop fails at once instead of after the wait.

**What must be true afterwards**
1. The clean-up restores the real environment in place: keys that were added go, changed ones get their old value; `process.env` itself is never replaced.
2. With and without the stand-in all 13 cases are green.
3. Case 2 also proves the wait: its first stop takes at least about the one second of `PHONE_TEST_LOCK_WAIT_SECONDS`, so that an early failure for another reason is red. Same style as the check in case 1. Show that this check is red with the old clean-up and the stand-in.
4. No other expected answer changes. No other file changes (I searched: this is the only place that replaces `process.env`).

**Checks:** from `projects/yaarian`: `node_modules/.bin/tsx --test scripts/phone-test-gaps.test.ts`, once plain and once with `NODE_OPTIONS="--require <absolute path of native-env.cjs>"`; the jest file `apps/mobile/__tests__/phoneCallTest.test.ts`; typecheck; lint. Write the results in `data/j5d/result.md`.

**Rules:** one commit, trailer `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`; push only `agent/T-051-j5c-all` by name, once, never with force. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, push to `main`; no subagents. A dcg block or a refused request: stop, report code and command. Skip `shipctl report`. Leave your scratch until I copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
