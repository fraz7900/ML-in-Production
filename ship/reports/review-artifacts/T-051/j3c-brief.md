# T-051 J3c: six small points of the J3 review, and one longer limit

Server only. The review of J3a and J3b passed; results in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `data/reviews/t051-j3a-opus-r1.json`, `t051-j3b-opus-r1.json`; its probes `ship/reports/review-artifacts/T-051/j3-opus-r1/`.

**Branch:** `agent/T-051-j3c-small-points` from `15a85acf` (`agent/T-051-j4a-staff-in`). Another builder still works on that line (image, README); T-055 changes `profiles.ts`, `friends.ts`, `safety/`; K3c1 changes `auth/invitations.ts`, `auth/replace.ts`, `staff/`: keep to the files below.

1. **F-T-051-401** (`config.ts:38`): a placeholder is refused as a secret or key also when it stands in quotes or has a comment behind it: any value that holds the README block's own placeholder text. A good secret with `<` or `>` in it goes on working; the README's words for an env file say that quotes are part of the value where that is so.
2. **403:** a test holds four good secrets with `<` and `>` (`a<b`, `<a`, `a>`, `<a>b`, each long enough).
3. **402:** a test holds that the closing's guard keeps status, code and the word for the log.
4. **413:** a test holds the check after the wait in `ready.ts` (a pause of the event loop between the answer and the look at it; the reviewer's `readiness.probe.test.ts` shows how). No real pause longer than about 100 ms in our suite: use the injected clock.
5. **414 and 311:** the limit for the sign-in to the events socket becomes 30 seconds, the same as a request (accepted by the reviewer: a stranger gains nothing by it), and stands as a number in a test. The two tests in `upgrade.test.ts` that fail at 30 s are changed with a reason in the commit. The comment and the README say the new number. A stop must still end within the time that the README names: show it.
6. **415:** the self-check of `check:image` sees whether an image is compared with its OWN commit or with the checkout (an older commit of this repository and a file that came later).

Tests first, red (for 2, 3, 4, 6: red with the reviewer's fault, then green with the code as it is). At most 250 lines; past 350 stop. Own test database `YAARIAN_TEST_DATABASE=yaarian_j3c_test`, dropped by you at the very end by its full name with a small script in `data/` that refuses every other name. Others run server tests too: at most 3 workers; the full backend suite once at the end: `npm test -w @yaarian/backend -- --maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`; a red run with time-outs is repeated alone and written down. Also `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`.
**Commands:** short plain ones, one step each; no heredoc, no `sed` or `perl` for edits, no variable in a redirect, no `rm` or `mv`, no `git checkout` of files, never `npx`; output files only in `data/` of your folder. A block by the command guard (dcg): stop that step, report code and command, do not reach the same thing in another way. No install, no container, no image, no pull request, no push to `main`, no force-push. The repository is public: no personal details. Never touch the folders `t-039-201-review-opus` and `t-039-s4-3-computer`.
Commit messages end with `Co-Authored-By: Gemini Helium <noreply@google.com>`. Text: `data/pr-t051-j3c-body.md` with a table of faults (fault, test that went red).

**Before you build:** read, then write me in at most 8 lines what is unclear, with your recommendation. If nothing is unclear, say so and begin at once.
