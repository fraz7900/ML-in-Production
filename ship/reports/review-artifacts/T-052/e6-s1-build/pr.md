## Summary

Adds the T-052 S1 erasure map for migration 042. It records the disposition, reason, step and completion-count requirement for 29 tables, with entries for all 211 columns, 34 foreign keys and eight index expressions. The fresh-migration test checks both directions and verifies PostgreSQL sample settings for text, JSON, binary values, their arrays and index expressions.

The map gives the friendship opener to the chat step and the consent projections and counters to the consent step. Registration consumes invitation codes. The periodic small-clean job clears expired sign-in receipt hashes and removes unused invitations 24 hours after expiry.

The source scans in `ended.test.ts` and `f6b-hold.test.ts` exempt exactly `safety/erase/map.ts`. The map names the same schema columns as the erasure predicates. A dedicated source test rejects imports, functions, arrows, calls, templates and SQL keywords in the map. The older scans still reject a copy of the condition in `loop.ts`.

## S2 handoff

- Four columns marked for emptying are currently `NOT NULL`. `accounts.bio` can use the existing empty string, `accounts.interests` and `accounts.languages` can use empty arrays, and `accounts.terms_version` needs a schema or representation decision.
- `accounts.used`, `profile_erased_at`, `erased_at` and the four report call-copy fields are added by S2.
- Remove call participants after room work settles and before the call. `room_cleanup` and `room_provisioning` also reference the call and must resolve first. A waiting inbox item is a design dependency without a foreign key.
- Remove messages, calls, consent owners, consents and pair notices before removing their friendship. Batch consent ops before writers and remove writers before owners. PostgreSQL can cascade ops when their writer is deleted, so the ops-first order bounds the work.
- The composite call binding requires practice calls to go before their talk requests. Attendance and reports refer to the permanent `call_refs` row. Migration 042 removed the FK on `reports.message_id`, allowing the report and copied text to survive message deletion.

## Verification

- The first catalog run failed against the empty map; the populated map passed.
- The initial safety, erasure migration and lock-scan run passed 610 tests and exposed two source-scan collisions with the new map. The revised `ended.test.ts`, `f6b-hold.test.ts` and `map.test.ts` suites passed all 13 tests. Typecheck and lint passed at the final source state.
- The full backend suite and a second run of the whole safety area were outside this verification pass.
- Verified each deliberate fault on its own. Logs and the rerunnable script are in `data/t052-s1/`.

| Fault | Test diagnostic |
| --- | --- |
| Omitted table | Add table schema_migrations to safety/erase/map.ts |
| Omitted column | Add the missing columns to safety/erase/map.ts (messages.sent_at) |
| Omitted foreign key | Add the missing foreign keys to safety/erase/map.ts (messages.messages_friendship_id_fkey) |
| Nonexistent column | Remove absent or duplicate column messages.phantom_column from safety/erase/map.ts |
| Statistics enabled on message text | Disable statistics for messages.text in a migration per safety/erase/map.ts |
| Unlisted index expression | Add statistics words for the missing index expressions to safety/erase/map.ts (messages.messages_sample_fault.1) |
| Blank sampling reason | Explain the statistics decision for accounts.client_version in safety/erase/map.ts |
| Missing column step | Give friendships.opener_asked_by its own erasure step in safety/erase/map.ts |
| Uncounted disappearing table | Count messages before completion or explain its countExemption in safety/erase/map.ts |
| Function in the map | Keep FunctionDeclaration out of the erasure map |
| Permanent-end condition copied to loop.ts | Both existing single-definition scans name safety/erase/loop.ts |
