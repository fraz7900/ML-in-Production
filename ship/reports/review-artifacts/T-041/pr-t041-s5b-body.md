## T-041 S5b: a room token and an accept say no more than an ordinary end

Stacked on S5a (`agent/T-041-s5a-one-ending`, `dfe0e94d`). Design: `t041-s5-design.md`, section 4 "Token route and accept" (D-345).

After a block, a staff act or a withdrawn consent, a request for a room token or "Accept" no longer tells the other person which it was, by code, text or waiting. The reason stands in the request's log line only.

### What changes
- **A call that is over** is refused for every kind before the session rule, friendship, consent or accounts are read, and without waiting for the clean-up of its room: 403 `not_accepted`. A friend call's ring that ran out reads 403 `ring_expired`, also when a block or suspension came after its time was over. A block within the ring's time reads `not_accepted`.
- **Token, call still live:** every refusal is 403 `not_accepted`, for friend calls too. One exception: the requester of a friend call whose own account was closed or suspended a moment ago still gets `suspended` (F-T-048-243).
- **Accept:** every refusal that comes from the other person or the pair is 409 `not_accepted` (not `conflict`, F-T-041-995). The callee's own `receiving_off` and `quiet_hours` stay named.
- On the locked path the early refusal is applied to friend calls only, so that the ran-out ring reads the same there. Other kinds do not need it: an ended call of theirs is refused before the locks, and after them the S4b decision already answers by kind with the one word.

No change to `packages/shared`, no migration, no app change, no package. `POST /v1/calls` still names `no_mutual_consent` to the caller (known since D-054).

### Changed tests: after a block the call is over
A block through the API ends the call, so "the call ended" is the true reason, also in the log. These four can no longer read `not_friends`; `not_friends` is held by the new test on a live call (cause written by SQL).

| `backend.test.ts` (lines at the base) | Old | New reply | New log code |
|---|---|---|---|
| 714, token of the first person after a block | 403 `not_friends` | 403 `not_accepted` | `not_accepted` |
| 715, token of the second person | 403 `not_friends` | 403 `not_accepted` | `not_accepted` |
| 768, mint beside a block, when refused | 403 `not_friends` | 403 `not_accepted` | `not_accepted` |
| 769, mint after that block | 403 `not_friends` | 403 `not_accepted` | `not_accepted` |

### Other changed expectations
Reply `not_accepted`, and the exact old reason as the code of the request's log line:
- `backend.test.ts`: `no_mutual_consent` (710); the recheck at the mint (`not_warmed_up`, `no_mutual_consent`, `not_adult`, `suspended`); `blocked` written by SQL.
- `rooms-s4.test.ts`: cold pair, token, `not_warmed_up`.
- `calls-warmup-consumer.test.ts`: cold pair, **accept**, `not_warmed_up`. This is the one test that named a reason of the accept.

One test is stronger than before, `rooms-kind.test.ts`, S4b-4 (`open` and unknown kind). Such a call has no deadline, so the first token request ends it.

| Request | Old | New |
|---|---|---|
| First, which ends the call | only that no token came | 403 `not_accepted` and the exact reason (`not_supported`, `unknown_kind`) in the log |
| Second, on the ended call | the exact reason | 403 `not_accepted`, log `not_accepted`: an ended call is refused before its kind is read |

### New tests (`calls-end-neutral.test.ts`)
- While a call lives, six causes give one and the same reply (status, headers but the date, body), for the token and for the accept, and each is named in the log.
- The callee's own settings stay named at the accept.
- Own and friend's suspension, each arriving at two moments.
- After a hang-up and after a block, with the clean-up held at a barrier in LiveKit: the event arrives and the token answers while it is held.
- A ring that ran out reads `ring_expired` with nothing, a block or a suspension on top; a block within the ring's time does not.

The twin test now also compares the token and the accept. `test-log-lines.ts` is a small helper that reads the refusal codes from the log lines.

### Breakages tried
Each turns at least one of the new tests red and was undone: early refusal only for practice; early refusal after the friendship check; `roomRefusal` naming the reason; the accept naming the reason; `conflict` at the accept; no early refusal under the locks; no `suspended` for one's own account; anybody's suspension named; a ran-out ring losing its word.

### App (read only, unchanged)
409 `not_accepted` at the accept ends the screen at once ("This call can't continue."). Any 4xx but 429 on the token is already final.

### Checks at `b224d07d`
- Full backend suite (`--maxWorkers=3`, 15 s limits): 152 files passed, 1 skipped; 1,794 tests passed, 10 skipped. The lock-site scan reports 47 sites, 0 violations.
- Typecheck, lint and `bash scripts/check.sh` pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
