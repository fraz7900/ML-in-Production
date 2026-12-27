# What the dress rehearsal found: one server line and the README (T-051, F-T-051-701 to 707)

Read `PROJECT.md`, `docs/project-map.md`, Parts C and D of `docs/lessons.md`, `ship/reports/review-artifacts/T-051/dress-s/t051.json` and its `REPLAY.md` in the main checkout. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go.

Branch `agent/T-051-dress-fixes`, already pushed, start **`505c96e2dd4b0f3a98b7da4b1cae7d679956859c`** (= `main` 2657a48e plus three reviewed README lines). First step after the go: `git switch -c agent/T-051-dress-fixes 505c96e2dd4b0f3a98b7da4b1cae7d679956859c`; push with `git push origin agent/T-051-dress-fixes`.

## 701: no voice question while friend calls are off (server)

`services/backend/src/friends.ts`, `checkCreate`. With `FRIEND_CALLS_ENABLED=false`, a request with `introPromptId: "voice_later"` is answered 400 `invalid_request`, like every other question that this sender cannot ask, AT THE SAME PLACE as those (after the 404 for a person who cannot be asked, before the 409 for existing friends), so that the answer tells nothing new about the other person. With calls on, nothing changes. Nothing in `packages/shared`, nothing in the app: its picker hides the question already, and a new database holds no old one.

Tests first, red for the right reason:
- off: `voice_later` → 400, no row, no event and no push for the other person; an ordinary question → 201 as before;
- off, towards somebody who is not there or has blocked the sender → 404 as before;
- on: `voice_later` → 201.

Then two planted faults, one by one (condition left out; condition also while calls are on), file cache off (`--no-fsModuleCache`), each proven loaded and red. If an older test sends `voice_later` with calls off, stop and tell me; do not change it.

## 702 to 707: the README (`services/backend/README.md`)

Short, true sentences; no new section where a line will do; check every statement against the code or by running it.

| Id | What must be true afterwards |
| --- | --- |
| 702 | The row of `PUT /v1/me/profile` names the optional bio. |
| 703 | Says from which folder the local staff command and `erase` run, and gives the compiled staff command with `STAFF_NAME` next to the source one. |
| 704 | Where invitation codes are explained: staff make them with the staff command (menu 3); it shows four groups with spaces for reading; the header `Invitation-Code` takes the 16 signs without spaces; the app does that by itself. |
| 705 | Under "For the first outside test", after the block: one numbered order: new empty database; no seed; the settings in a file outside the repository, loaded into EVERY process (`node --env-file=<file>`); build; start the server first, it brings the tables; `/readyz` answers 200; `erase check`; then the staff command and the invitation codes. The rehearsal's `REPLAY.md` has the commands that worked. |
| 706 | The HTTP table (or one sentence under it pointing to the contract files) covers `/v1/account/status`, `/v1/me/practice`, the talk requests and the v2 consent paths. |
| 707 | The paragraph on switched-off calls says that its 409 and 403 are for calls that exist, an unknown call id is 404, and that a person's own `receiveCalls` and the mutual consent are only wishes, which may be saved while the server's switch is off. |

No secret and no real address in any example. `settings-list.test.ts` and `auth/account-status.test.ts` read the README: run them.

## Limits and result

Own worktree only; scratch `data/dress-fix/`, made in a command of its own before the first log goes there. Own database `yaarian_dressfix_test` on 127.0.0.1 through `YAARIAN_TEST_DATABASE`, dropped at the end by its full name; the containers are running, start or stop none. No `npx`, `sed -i`, `perl`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, no fetch, install, pull request, push to `main` or force-push, no subagents. A dcg block: stop and report code and command (tracked files in your worktree and own scratch: the edit tool, D-162 and D-583). Untracked files that you find are not yours. Asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts, few and larger. At most two workers.

Run at the end: the friends tests, both README tests, `src/lock-sites`, typecheck, lint. The orchestrator runs the rest. Commits: tests and server line, then README; trailer `Co-Authored-By: Codex <noreply@openai.com>`. Leave the text of the pull request as `data/dress-fix/pr-text.md` (what changes for whom, how checked, no personal, cost, tester or legal details), and report the full head, the red and green counts and the table of planted faults. Skip `shipctl report`. Leave the scratch until I have copied it.
