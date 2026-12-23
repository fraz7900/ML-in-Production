## T-048 S4: a block that comes after the account was closed

Branch `agent/T-048-s4-late-block`, on top of S3b (`fa1db22e`). Design 4.2.

### What it does
Somebody may still have a closed account on an open chat and block it then. The living account of that phone is then *line-blocked* towards them, unless the two are connected (friends, or a pending request that both see).

- The living account does not find the blocker in discovery; the profile and a new request are 404. One SQL fragment in `db.ts` (`lineBlockedSql`), used in discovery, profile and the creation of a request. It counts only for the one who acts or is shown something.
- A request the blocker sends to that account answers 201 and reads `pending`, and is stored `held` (migration `030_held_requests.sql`). Its recipient gets no event, no push and no list entry, and every action on its id is 404, whatever its status. One helper, `sees`, decides it in events, both action checks and, in SQL, the list (before its limit of 200).
- A held request is no *use* of the account that got it (`replace.ts`).
- The comment in `replace.ts` on D-356 now says what was decided (D-367).

### Choices to check
- **The second check of an action cannot be reached by any test.** The first check answers 404 already, and `held` never changes. It stays because what follows it writes and tells, so the rule does not rest on the precheck alone. Removing it leaves all tests green (tried).
- **`USED`:** a held request can only turn `declined` through its recipient's own block. Without `NOT held` that block would mark an account as used by a request it never saw.
- **"A pending request that both see"** is pending, not held and not past its time. One that ran out and is not yet swept does not connect.
- **A block *of* somebody *by* the closed account** counts too, as the design says. No request can write such a block; its test writes it by SQL.
- **X's side** is compared with and without the late block: status, headers without the date, body, the text of every statement in order, and the events, over twelve requests. No clock time.

### Limits
- A request that is already on its way when the block on the closed account is stored arrives as an ordinary one: that block takes the key of another pair. It is like a request made just before a block; the recipient can block.
- **Rollback past 030:** the README sets pending held requests to `expired`. **What somebody could still see with an older server:** the recipient of a held request finds it in the raw reply of their request list (the sender's account id, the fixed prompt, the times, `expired`), not in the app, which lists pending requests only. The older server also has no line rule.
- Practice requests (`talk_requests`) do not follow the rule yet (T-041 S6).

### Changed existing tests
None. New file `line-block.test.ts`.

### Size
444 lines (428 added, 16 removed) in 7 files, about 370 of them the new test file. Past the 420 named in the plan.

### Checks

- At `bba7ef9c`, full backend suite (`--maxWorkers=4 --testTimeout=15000 --hookTimeout=15000`): 142 test files passed, 1 skipped (`webhook-stack.test.ts` needs `YAARIAN_WEBHOOK_STACK`); 1598 tests passed, 10 skipped, 0 failed. Typecheck and lint pass.
- `bash scripts/check.sh` passes; it was run on the branch above this one (`ad974aec`), which contains this head.
- The line-rule tests were red before their code, and so were the held-request tests.

Deliberate breakages, each turns `line-block.test.ts` red (19): either direction of the block in the fragment; friends not connected; a removed friendship connecting; a pending request not connecting; any request connecting; a run-out one connecting; a held one connecting; no line rule in discovery and profile; none for a new request; nothing held; held by the sender's line instead of the recipient's; updates, the received event or the push reaching the held recipient; the first action check; the held one listed; left out only after the limit; a held one counted as a use.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
