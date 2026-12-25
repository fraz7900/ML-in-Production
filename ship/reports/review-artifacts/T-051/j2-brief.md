# T-051 J2: what the joined version still needs before anybody outside uses it (F-T-051-181 to 183, 196, 211, and a server switch for friend calls)

J1 and J1b passed (`data/reviews/t051-j1-opus-r1.json`, `t051-j1points-opus-r1.json`, `t051-j1b-opus-r1.json` in the main checkout; scripts in `ship/reports/review-artifacts/T-051/j1-opus-r1/`, above all `staging.mjs`, `order.mjs`, `stops.mjs`). One thing is more than a small point: **the first outside test has no calls, but the server has no switch for them.** No screen leads there, yet a changed app could start a friend call. A thing that is off must be off at the server.

**Two slices, two branches, one after the other**, from `f6128ce2`.

## J2a: `agent/T-051-j2a-calls-off` (CRITICAL: `calls/**`, `rooms/**`)
1. **Setting `FRIEND_CALLS_ENABLED`** (`true` or `false`). In development and test absent means `true`, so that every present test stays as it is. In staging and production it must be said, else the start stops with a fixed code, as with `INVITATION_REQUIRED`.
2. **Off means:** `POST /v1/calls` answers the refusal that the contract already has for a call that cannot be made (look which word tells the caller least and which the app shows sensibly today; no new word, no change in `packages/shared`); accepting a call that was started before the switch too; no room, no token, no push, no ring to anybody. The other person learns nothing.
3. **What protects goes on:** ending, declining and cancelling a call that still runs; taking a consent back; the must-end loop and the sweeps. Consents may still be read; a new one may be given or not: say what the app does today and keep it.
4. **The LiveKit settings:** can the server start in staging without a LiveKit that exists, when calls and practice are off? If it insists on addresses and secrets, say which; change nothing there without me.
5. A test over all routes: with both kinds off, no request of any kind, by an ordinary or a changed app, leads to a room, a token or a ring.

## J2b: `agent/T-051-j2b-ready-to-ship` from J2a's head
1. **181:** the build and the image hold a second entry when there is one: `check:image` names the entries it expects, and one that is missing is red. The staff command itself comes later; take a small stand-in in the test, not in the build.
2. **182:** the image says from which commit it was built (a label and a line at the start of the server's log; from a build argument; "unknown" is red in `check:image` unless asked for).
3. **183:** ONE list in the README of every setting: needed where, default, what a wrong value does, the start's error word; and the settings for the first outside test in one block without secrets. A test compares the list with `config.ts` and the fixed codes, so that it cannot grow old. The start warns (one fixed word each) for: no `MIN_CLIENT_VERSION` in staging or production; `FRIEND_CALLS_ENABLED` on without the webhook.
4. **196, 211:** the README's old places; the rule for a test database's name (it ends in `_test` and never holds `live`, `prod`, `staging`; what about `yaarian_v2`?).
5. `scripts/phone-test-stop.ts` allows 60 s instead of 10.
6. Build the image anew from this head (docker as in `h1d-brief.md`, tag `yaarian-backend:first-test-2`), `check:image`, `test:built`, and one start with the block of settings from point 3: a tester's path as in the reviewer's `staging.mjs`.

At most 300 lines each with tests; past 400 stop with the cut. Own test database (`YAARIAN_TEST_DATABASE=yaarian_j2_test`). The full backend suite once at the end of each, the app's tests only where you touch them. The rules for commands and the way to finish are those of `j1-brief.md`; no variable in a redirect; long runs as background commands whose log you read when they end. Texts `data/pr-t051-j2a-body.md`, `data/pr-t051-j2b-body.md`. Open cases: collect while reading, then stop once with options and your recommendation.
