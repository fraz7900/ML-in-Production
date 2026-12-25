# T-051 H12a: the server answers an app that is too old

An app build that has left the house cannot be taught anything later. So the first one must say its version and understand "too old". The contract is made (`packages/shared/src/access.ts`, second half: read every sentence). This slice is the SERVER; the app follows as H12b, after S2a3.

**Read:** `access.ts`; `app.ts` (hooks, error handler), `config.ts`, `http.ts` and `logging.ts` (fixed codes), `auth/barred-routes.test.ts` (a test that knows every route: the model for yours), `admission.ts` (`onRoute`), the README's list of settings.

**Branch:** `agent/T-051-h12a-too-old` from `agent/T-051-h10-0-access-contract` (its head is in my message). `npm run build:shared` first.

1. **Setting `MIN_CLIENT_VERSION`** in `config.ts`: the form of `ClientVersion`, or absent. Absent: nobody is refused and the header is not looked at, in every environment. A malformed value stops the start with a fixed code, like the others. README: what it does, and that it is raised only when the newer app is with the testers.
2. **The comparison** as numbers, part by part (`0.10.0` is newer than `0.9.9`), in a small file of its own. With a lowest version set, a missing, malformed or doubled header counts as too old.
3. **One hook, before the sign-in, the database and the rate limits:** 403 `{ "error": "client_too_old" }`. It holds for every `/v1` and `/v2` route by default, so that a new route cannot be forgotten. The exceptions are ONE list in the code, by method and route pattern:
   - `POST /v1/blocks`, `POST /v1/reports`
   - everything under `/v1/calls/:callId` (state, actions, token); NOT `POST /v1/calls`
   - `POST /v1/friend-requests/:id/actions`, `POST /v1/talk-requests/:id/actions`
   - everything that writes a call consent (v2 and v3), `PUT /v1/me/call-settings`, `PUT /v1/me/practice`
   - `POST /v1/session/renew`, `DELETE /v1/session`, `GET /v1/account/status`

   Some of these can also start something ("accept"). That is accepted: the body is not read for this, and a refused "End" would be worse. Health routes, the readiness route, the webhook server and the WebSocket are not concerned.
4. **Suspended and too old:** the app must still learn that it is suspended, which it does through the status route. Nothing to build; one test.
5. **The code is known** where fixed codes are listed (`http.ts`, `logging.ts`). The log line has the word and the route, never the version sent, and nothing that links a version to an account.
6. **Tests:** every route of the running server is either refused or in the list, found from the routes themselves: a new route that nobody thought about is refused, and an entry without a route turns red. The boundary (one below, the same, one above, `0.9.9` and `0.10.0`). A refusal reads and writes nothing in the database and takes nothing from a rate limit. Without the setting every answer is as today. One deliberate fault for each promise.

At most about 250 lines; past 350 stop with the cut. No change in `packages/shared`, no migration, no app.
Checks: your tests, `auth/**`, config and logging tests, typecheck, lint, `check.sh`, `test:e2e` once; the full backend suite once at the end when no other runs (`pgrep -af "maxWorkers=3"`): `npm test -w @yaarian/backend -- --maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`. Deliberate faults with `--fsModuleCache=false` and an own plugin name each.
Commands: files with your write or edit tool; no heredoc, no `sed`, no `awk`, no variable in a redirect, no `rm`/`mv`, tools only from `node_modules/.bin`, never `npx`; short single steps. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of your folder, cleaned at the end with `agent-scratch-clean` (dry run first); files of others in `data/` stay. No fetch, no install, no container, no pull request. Commit and push every step (ordinary push; commits end with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`). Nobody pushes to `main`, force-pushes or deletes a branch. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details.
Text `data/pr-t051-h12a-body.md` (what changes for users: nothing until the setting is set; tests and faults; results; limits; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`). Open cases: collect while reading, then stop once with options and your recommendation.
Finish with: head, lines, each point with its test, results, what you are not sure of.
