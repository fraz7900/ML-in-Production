# j5d2: two outdated end-to-end scripts (same builder, same branch, one commit, one push)

Head now: `7b086685275a2e9bfea6a44a9a19f37912c72576` on `agent/T-051-j5c-all` (pull request #212). Your j5d change is read and fine.

GitHub's step after `test:m1` is `npm run test:e2e`. It has never been reached on GitHub for this branch. The orchestrator ran its
five scripts here: `e2e-smoke`, `e2e-practice-call` and `e2e-deletion-app` pass; two fail, both because the script is out of date.
The product is right in both cases and stays as it is.

## 1. `projects/yaarian/scripts/e2e-consent-call.ts`, `befriend`

"accept friend request: response (200): response failed strict schema validation". The reply to
`POST /v1/friend-requests/:id/actions` is now `FriendRequestAnswer` (`packages/shared/src/friends.ts`, about line 193): the request plus,
after an accept, the friendship. The script still reads it as `FriendRequest`.

- Read it with `FriendRequestAnswer` (stay strict).
- Check that its friendship is the one that both lists show (same id), so that the new field is really tested.
- The first call (`POST /v1/friend-requests`) still answers `FriendRequest`: leave it.
- Behind this point the script has not run for a while. If more of it is out of date, repair it the same way, and say what and why. If
  you think that the server is wrong, stop and tell me instead.

## 2. `projects/yaarian/apps/mobile/e2e/practice.e2e.ts`, "sign-out while waiting takes the request with it"

Last line: `createPracticeApi(a.client).one(requestId)` gives `ApiError: network`. Since `6f621e83` the client of a session that has
ended sends nothing any more (`live` in `src/api/client.ts:240`), on purpose. The test must ask the server in another way.

- Ask with a client of its own that holds ALICE's token, as the last test of the file does with `mine`
  (`new ApiClient({ baseUrl: run.baseUrl, getToken: () => ALICE.token })`). The expected answer stays `"cancelled"`.
- Change nothing under `src/`.

## Checks (logs in `data/j5d2/`, literal paths, one command per log)

1. Before the change: both scripts red, with the messages above (your red proof).
2. After it: `npm run build:shared`, `tsc -p scripts/tsconfig.json`, then each of the five scripts with
   `node_modules/.bin/tsx scripts/<name>.ts`, from `projects/yaarian`. Two or three may run at the same time if they do not share a
   database or port; look first.
3. One planted fault each, then taken out again with Edit: (a) compare the friendship id with a wrong one: red; (b) in the practice test
   leave out `await a.signOut()`: red.
4. `npm run typecheck` and `npm run lint`: exit 0.

The compose containers (Postgres, Redis, LiveKit) are running; do not start, stop or change them. The scripts make and drop their own
databases.

## Limits

Only the two files above. One commit, `test(yaarian): ...`, your usual trailer, one push to `agent/T-051-j5c-all`, not forced. All rules of
`j5d-brief.md` stay (no `npx`, `sed`, heredoc, `rm`, `mv`, `git checkout` of files; a dcg block: stop and report code and command).
Push as soon as the checks are done: GitHub is running on the old head, and your push ends that run and saves minutes.
Leave `data/j5d/` and `data/j5d2/` for me to copy. Finish with a short report: what changed, the table of checks, what was not run.
