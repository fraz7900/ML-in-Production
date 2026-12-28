# feat: delete the bare friendship row of an erased account, used by nothing yet (T-052 S6a1)

Branch `agent/T-052-s6a1-bare-pair`, head `96d00d4ce51a674bdd2295e6eb530c913b82f40b`, base `3856cd4b` (S2b, T4, S4 and S5 merged).
316 added lines, 3 removed. Critical area: `safety/**`.

## What it does
When every step of a pair is done, what is left is the bare friendship row: who, since when, until when.
`eraseBarePairStep(pool, friendshipId)` deletes it, one friendship per transaction, under the pair keys (exclusive),
with lock 250 ms and transaction 1 s. It answers `deleted`, `nothing_left` or `waits`.

The `DELETE` itself asks all of:
- the profile of one of the row's two accounts is erased (`profile_erased_at`);
- the chat step is done (`chat_erased_at` set) and no message is left;
- the consent step and the call step have no work, asked of the rows (F-T-052-1320).

It takes no consent era lock: it writes no consent state, and every writer of consent state holds the pair keys.
`bareEraseWorkSql` is exported for S6b. There is no caller in `src/`, and `ERASING=all` stays refused.
Nothing goes by a cascade: no foreign key to `friendships` cascades.

## One existing test changed
`consent-step.test.ts`, "has no caller in src/ yet", failed any file that names `consent-step.js`. This step has to
read `consentEraseWorkSql` from it. The guard now asks two things: only `consent-step.ts` names `eraseConsentStep`, and
only `last-step.ts` imports the module.

## Tests
`last-step.test.ts`, with shared setup in `test-last-step.ts` (not scanned as server code: its name has `test-`).
Rows are made by the real routes and steps; rows that arrive late are written by SQL, because no real step can leave
them there. T-027 has no unfriend route, so the unfriending runs the block's statement under the block's keys.

The red commit (`68981aa9`) was red only because `last-step.ts` was missing. The planted faults carry the proof.

## Planted faults (each alone, `--no-fsModuleCache`; all red)
| Fault | Red test | Message |
| --- | --- | --- |
| profile condition left out | never takes the row of two people whose profiles are both there | expected 'deleted' to be 'waits' |
| `chat_erased_at` left out | waits while the chat step is not done | expected 'deleted' to be 'waits' |
| no-message condition left out | waits for a message that arrives just before | foreign key `messages_friendship_id_fkey` |
| consent condition left out | consent step not done; warm-up time arrives just before | foreign key `consents_friendship_id_fkey`; 'deleted' to be 'waits' |
| call condition left out | waits while the call step is not done | foreign key `calls_friendship_id_fkey` |
| `closed_at` for `profile_erased_at` | never takes the row of two people; names the pair as work | 'deleted' to be 'waits'; expected 1 to be 0 |
| pair keys left out | 4 of the 6 two-connection tests | the wait never appears in `pg_blocking_pids` |
| conditions asked only before the `DELETE` | message and warm-up arriving late; twice at once | foreign key; 'deleted' to be 'waits'; ['deleted','waits'] |

With the message, consent-row or call condition left out, the database's foreign keys still refuse the delete.
The columns on the row itself (warm-up time) have no such backstop.

## Checks
`src/safety`, `src/staff`, `src/lock-sites*.test.ts`, `src/auth/small-clean*.test.ts`, `src/files-off.test.ts`:
89 files, 1293 tests pass. Typecheck and lint pass. No full backend run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
