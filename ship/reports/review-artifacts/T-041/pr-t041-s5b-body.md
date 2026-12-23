## T-041 S5b: a room token and an accept say no more than an ordinary end

Stacked on S5a (`agent/T-041-s5a-one-ending`, `dfe0e94d`). Design: `t041-s5-design.md`, section 4 "Token route and accept" (D-345).

After a block, a staff act or a withdrawn consent, a request for a room token or "Accept" no longer tells the other person which it was, by code, text or waiting. The reason stands in the request's log line only.

### What changes
- **A call that is over** gets no token, for every kind, and is refused before the session rule, friendship, consent or accounts are read: 403 `not_accepted`. A friend call's ring that ran out reads 403 `ring_expired`, also when a block or suspension came after its time was over. A block within the ring's time reads `not_accepted`.
- **Token, call still live:** every refusal is 403 `not_accepted`, for friend calls too. One exception: the requester of a friend call whose own account was closed or suspended a moment ago still gets `suspended` (F-T-048-243).
- **Accept:** every refusal that comes from the other person or the pair is 409 `not_accepted` (not `conflict`, F-T-041-995). The callee's own `receiving_off` and `quiet_hours` stay named.
- On the locked path the early refusal is applied to friend calls only, so that the ran-out ring reads the same there. Other kinds do not need it: an ended call of theirs is refused before the locks, and after them the S4b decision already answers by kind with the one word.

No change to `packages/shared`, no migration, no app change, no package. `POST /v1/calls` still names `no_mutual_consent` to the caller (known since D-054).

### Which requests do not wait for the clean-up of an ended call's room
This is about the **token request** only. The clean-up holds the call row while it waits for LiveKit.
- A request that begins after the end has committed is refused by the plain read and locks nothing.
- A request that began before, and has not locked the call row when the end commits (it is in the room probe, or waits for the pair key behind a block), now asks only for a live row. It finds none, starts once more and is refused by the plain read.
- A request already waiting for the row itself behind a hang-up is woken by that commit, ahead of the clean-up that starts after it. No lock rule forces this order.

Not covered: the call actions, `accept` among them, lock the row of an ended call as before and can wait, after a hang-up and after a block alike. A call whose time is over but not yet stored as over goes through the locks. If a call changes under the probe and then ends, the second attempt answers 503 `internal`, as before.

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

### The end-to-end check, `scripts/e2e-consent-call.ts`
The required check runs it (`npm run test:e2e`).
- S5b words: the token after a block expects `not_accepted` (was `not_friends`); the token with one consent expects `not_accepted` (was `no_mutual_consent`); two labels follow.
- **S5a, in a commit of its own:** after a block, `call.ended` carries the reason `hangup` (was `ended`). It belongs to S5a and moves there when the stack goes onto main.

No other script under `projects/yaarian/scripts` and no CI file expects a word that S5a or S5b changed.

### Lock-site tests
Three planted faults in `lock-sites.rooms-s4.test.ts` are anchored on the token route's lock line, which changed. Their anchor moved; the faults are the same. One of the three now also asserts that its fault was planted.

### New tests (`calls-end-neutral.test.ts`)
- While a call lives, six causes give one and the same reply (status, headers but the date, body), for the token and for the accept, and each is named in the log.
- The callee's own settings stay named at the accept.
- Own and friend's suspension, each arriving at two moments.
- After a hang-up and after a block, with the clean-up held at a barrier in LiveKit: the event arrives and the token answers while it is held.
- The same for a token request that began before the hang-up or the block and was in the room probe when the end came.
- A ring that ran out reads `ring_expired` with nothing, a block or a suspension on top; a block within the ring's time does not.

The twin test now also compares the token and the accept. `test-log-lines.ts` is a small helper that reads the refusal codes from the log lines.

### Breakages tried
Each turns at least one of the new tests red and was undone: early refusal only for practice; early refusal after the friendship check; `roomRefusal` naming the reason; the accept naming the reason; `conflict` at the accept; no early refusal under the locks; no `suspended` for one's own account; anybody's suspension named; a ran-out ring losing its word. The new test for a request that began before the end was red before the token route was changed.

### App (read only, unchanged)
409 `not_accepted` at the accept ends the screen at once ("This call can't continue."). Any 4xx but 429 on the token is already final.

### Checks at `c0be3fae`
- Full backend suite (`--maxWorkers=3`, 15 s limits): 152 files passed, 1 skipped; 1,796 tests passed, 10 skipped. The lock-site scan reports 47 sites, 0 violations.
- `npm run test:e2e` passes against the local development stack.
- Typecheck, lint and `bash scripts/check.sh` pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
