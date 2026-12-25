## What this brings for users

Nothing you can start yet: calls and practice calls are still switched off, so this group prepares how a call ends.

When friend calls are switched on, a block during a call will end it so that the other person sees an ordinary hang-up, cancel or decline. A suspension, a ban or a restriction will end a live call within a few seconds as a rule (longer while another request or a repair holds the call), in the same way. A refused room token or "Accept" will no longer say whether a block or something else was the reason. The call screen keeps the friend's name when the friendship ends during the call.

This group goes in after the first group (#208), which is on `main` now. Its head `acbbdab6` is the reviewed head `5406ee07` with `main` merged in: `main` is exactly the first group, so not one line of the content differs from `5406ee07`.

## Slices

| Slice | Head | Content |
|---|---|---|
| T-041 S5a | `dfe0e94d` | One way to end a call, and a block uses it; contract comments on what ends a call |
| T-041 S5b | `c0be3fae` | A room token and "Accept" say no more than an ordinary end; a waiting token request does not wait for the clean-up of an ended call |
| T-041 S5c1 | `9750a987` | A loop every 3 seconds ends each call that may no longer go on |
| T-041 S5d | `28ba52a5` | App: the call screen stays mounted between chat and tabs and keeps the friend's name |
| T-041 S5c2 | `ffc40030` | A block skips a held call row, and a room repair or clean-up of a live call starts no new request later than about 4 seconds after it took the call (so the call is free again after about 6 seconds) |

## Merge conflicts

- `app.ts` and `logging.ts`, at S5a: S5a was built on an earlier version of S4d and repeated its loop-stop hook lower down. The repeated hook is left out. The log codes of both sides are kept.
- `app.ts` and `logging.ts`, at S5c1: two loops each add a hook that stops them when the server closes. Both are kept, the earlier loop's first. The log codes of both are kept.
- `services/backend/README.md`, at S5c2: the paragraph about the loop. S5c1's current wording is kept and S5c2's sentences about held rows and room repair are added. The sentence about 25 calls a pass is dropped, because one pass now works through the whole list. The sentence that a block never waits is corrected: it can wait.

One clash that Git does not show, between S5c1 and S5c2, in `calls-end-races.test.ts`. A test from a late fix of S5c1 waited for a block to queue behind a held call row. S5c2, which was built before that fix, makes the block skip a held row, so it never queues and the test failed. That one case now waits for the block to be stored, then starts the loop, and has a new name: "a block that comes before the loop skips the held row and is stored at once; the loop ends the call". It goes red if the block waits for the row again. No server code changed for this.

Two commits follow the merges: a test in `calls-held-row.test.ts` that needs S5b is switched on, and the test change above.

## Database changes

None. No new migration, no package or lockfile change and no new setting. In `packages/shared` only comments change (`safety.ts`, `talk.ts`). There is one new log code, `call_must_end_failed`.

## Known limits

To be looked at before calls are switched on:

- A block does not wait for the repair of a call's room and is then stored at once. It does wait when another request for the call already waits for its row: about 6 seconds, and longer to be answered.
- F-T-041-1364: behind the clean-up of an earlier call of the same two people, a block can be held up for up to about 10 seconds. (Measured before S5b was joined; S5b removes one way into this, others remain.)
- A block that is stored while the room of the ended call is not yet closed still answers 503, and the app says "Couldn't block this person" although the block is stored. This is older than this group.
- A room repair needs up to five answers from LiveKit in a row. With answers slower than about 1.2 seconds it does not finish and starts again; the room token stays unavailable, an alert is raised, and the call has to be ended by hand or by its own time limit, because the 30-second loop is off. A database reply more than 0.5 seconds late is not covered by the 4-second rule.
- F-T-041-1661: if the signing of a request fails after a removal that ran out of time, the clean-up counts one attempt too many, so an alert can come a little earlier.

Other limits:

- Call actions, "Accept" among them, on a call that has already ended can still wait behind the clean-up of its room.
- After a block that left the call to the loop, the blocker's call still counts for a few seconds, so a new call by the blocker is refused until it has ended. With an open friend request between two practice partners, the other person sees the request end a few seconds before the call does.
- Practice partners who are not friends still show as "Your friend" on the call screen.

The known limit of the 30-second loop named in the first group (F-T-041-1081) is unchanged.

## How to go back

Revert the commit this pull request puts on `main`, in a new pull request. There is no database step. Calls that were ended stay ended. Do it while no test call is running: a call that a block has left to the new loop would lose the worker that ends it. Once a later group is on `main`, a plain revert will probably conflict; then that group goes back first. Running the earlier server on data written by this one was not tried for this group.

## Checked locally

GitHub's checks have not run on this branch.

- Backend suite: 1919 passed, 10 skipped (156 files passed, 1 skipped)
- Shared tests: 364 passed
- Mobile suite: 1630 passed, 10 todo, 123 suites
- Typecheck and lint: passed
- `npm run test:e2e`: passed (8 script tests, 23 checks)
- `scripts/check.sh` (offline): passed (69 tests, then 83 passed and 1 skipped)

No Android build and no test on a phone was made from this branch.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
