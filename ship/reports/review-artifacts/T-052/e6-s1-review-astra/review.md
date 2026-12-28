# T-052 E6 S1 Astra round 1 — FAIL

Head 078b74bf28f63b364670fa6b16882e7dbe0a8eab, base 27f2f4440073a7f1bb05e019b8bc930d3cbaa705. Four files, 468 additions within the agreed 470. No runtime import, migration, SQL mutation in the map or change to ERASING. The findings and their individual proofs are in result.json. All fault results are for temporary changes to isolated test schemas or source, not observations of production data.

## 1. Dispositions and writers

I compared the migration sequence, including defaults, generated values, triggers and backfills, with the SQL writers and deletion paths. writers.log lists every column with type, target and map decision. All 29 tables agree with section 6 on the intended dispositions. The two new columns on existing tables are accounts.barred_at and friendships.chat_erased_at. erase_line contributes id and line. Migration 042 backfills evidence and removes reports_message_id_fkey. The numbers rise from 28/207 to 29/211. No missing S2 field is due in S1.

| Tables | Writer and deletion check |
|---|---|
| accounts, sessions, account_erasures, invitations | auth/replace, routes, close-account, delete-account, invitations, small-clean, staff/codes and decide, profiles, consent/routes, talk/routes, seed and migrations 029/035/038–042. Closed shells keep lineage and handle reservation, with same-line reclaim rewriting the old handle. Barred deletions keep the bar and install hash until closure. install_id is forced null. Staff and personal deletion receipts differ. Sessions go on closure or barred deletion. |
| blocks, call_kind_restrictions, staff_log | safety/routes, auth/replace, staff/store and migrations 026/037/041. Pseudonymous relationships and decisions do describe people. No arbitrary message or handle in these tables. Staff codes are short. |
| messages, friend_requests, friendships | chat, friends, catalog, safety/routes, safety/erase/chat-step, consent/routes, confirmation and era. Catalog choices and question opener, both sides’ messages and later consent projections have the expected separate steps. Request storage for 16 days is planned S3, not current list behaviour. |
| consents, consent_ops, consent_writers, consent_owners, pair_notice, consent_era | Triggers 018/021, consent/ordering, v3, routes, notice, era and safety/routes. Owner and notice rows appear on friendship insert. Only writer deletion cascades to ops. Client UUID validation proves format, not randomness. |
| calls, call_participants, call_refs, talk_requests, call_attendance, call_kind_switches | calls/routes, end and practice-start, talk/routes, facts, accept, end and retention, rooms/routes and attendance, migrations 013/022/026/027. Generated accepted binding and permanent call references. The bare call id can still be joined to a retained report. Nonaccepted old requests already have a cleaner. Practice erasure remains deferred. |
| room_cleanup, room_provisioning, livekit_inbox, livekit_sweep_cursor | calls/routes, rooms/media, join-check, sweep, webhook. Reconciliation owns pending work. Completion nulls target fields, then done events age out. The cursor uses in-scope calls and is removed when the pass finishes. The inbox has a broader input domain. |
| reports | safety/routes, staff/store, migrations 025/037/040/042. Evidence and bio are independent copies with their own clock. New call facts await S2/T2. |
| erase_line, schema_migrations | safety/erase/line, db.migrate and 042. Cutoff and filenames only. |

## 2. Statistics

All 12 design exclusions and lower(handle) have target 0. No missing 042 setting. The 100 columns marked sampled have default targets. Depending on distribution, PostgreSQL can retain actual values in common values or histogram bounds and array elements. Random account, pair, call, report, message, participant and request ids are linkable pseudonyms. The six least/greatest slots expose individual account ids and the exclusion expression uses ranges from deterministic hashes. Catalog arrays, prompts, version numbers, minute pairs, dispositions, report categories and staff codes can reveal choices or activity but are not unrestricted user prose. The filename is internal. Unlabelled UUIDs, dates and timestamps can be sampled too. The existing UUID install_id cannot be populated. The staff and webhook assumptions need narrower wording. I did not measure frequency distributions for every column.

A whitespace reason fails by trim. A generic phrase passes even with sample data. A JSONB domain escaped the type switch. Enums, ranges, inet, uuid, composites and dates get column coverage but no automatic statistics requirement. An ordinary string category is covered. A new index slot fails, an existing slot with a new expression passes. Extended expression statistics actually preserved the lowercase marker after the source changed. See extended.log and sampled.log.

## 3. Scope and diagnostics

Current-schema ordinary and partitioned tables and regular partitions are in scope. Generated columns are visible. Dropped attributes are excluded correctly. Ordinary views, sequences and triggers are not independently stored row copies here. The existing view is room_reconciliation, the sequences serve ordering and triggers can populate other tables. Trigger semantics are not checked. Materialized views store data, and a migration can qualify another schema. Those tests passed with unmapped objects. Foreign key names and ordered endpoints are checked, delete actions and destination namespaces are not. Failures for ordinary omissions name the object and map path. A new relation outside the filters receives no diagnostic.

## 4. Completion

All 14 goes tables are counted, including deferred practice and linked invitations. The filled fixture deliberately removed dependencies in SQL order without applying the future business checks. It left two retained reports, two permanent refs, a pending webhook without an FK and an expired receipt hash. S5 must gate calls on pending work before deletion. S6 needs the separate profile check and a decision about expired receipt fields and newly issued invitations. The day-29 writer test used staff/codes.makeInvitation with the menu's 14 days. No claim that S6 exists today.

## 5. Consumers

Filter Object.entries by disposition === "goes" and emptiedBy for whole-row steps, and by countBeforeFinish independently. Retained rows also have emptiedBy for field updates. Read tuple position 5 for overrides, including the opener, consent and bar lift. No prose needed for these lookups. The map has no ownership predicates, join paths, practice versus friend row filters or ordering algorithm. Foreign-key strings are for review. countExemption is unused. No file code is needed yet.

## 6. Scan exceptions

The approved exceptions are narrow by path. Keyword and AST denials do not prohibit a plain string expression. condition.log shows the loaded LEAST expression and 13 passes. old.log shows both original guards failed on the isolated same string. The base had no map, so the control file contains the string alone to avoid false positives from the catalog.

## 7. S2

order.log confirms exactly accounts.bio, interests, languages and terms_version among emptied NOT NULL columns. The terms decision stays with the orchestrator. Foreign-key checks rejected early deletion of friendship, call, talk request and consent owner. The stated order succeeded with rows. Batch ops before writers, writers before owners. Remove consents, owners, notice, messages and friend calls before friendship. Resolve room work and remove participants before calls, practice calls before talk requests. Attendance and reports depend on call_refs, and the message copy survived. The pending inbox check is separate.

## Reproduction and checks

From this review worktree at the head with existing dependencies and local services, run sequentially on a fresh assigned DB. Scripts live in data/t052-s1-a. Do not run concurrent edits. The other-schema fault assumes a fresh database. Logs correspond to the named cases.

- bash data/t052-s1-a/checks.sh passed 37 files, 613 tests, 72 lock sites and zero violations. In projects/yaarian, npm run typecheck and npm run lint passed.
- projects/yaarian/node_modules/.bin/tsx data/t052-s1-a/order.mts and the same runner with writers.mts passed. The first setup attempts needed NODE_ENV=test and a required room SID, both corrected.
- node data/t052-s1-a/faults.mjs passed its expected outcomes. Each case prints LOADED and uses --no-fsModuleCache. generated, partition, newLink and reordered had 1, 2, 1 and 1 AssertionError failures respectively out of six. The last changes the target of an existing key. other, material, extended, action, expression, sampled and domain passed 6/6 each. condition passed 13/13. Clean control 6/6.
- node data/t052-s1-a/old.mjs reproduced both expected assertion failures, five unrelated tests skipped. Initial sandbox EPERM on git show was resolved with permission.
- projects/yaarian/node_modules/.bin/tsx data/t052-s1-a/drop.mts verified the assigned database absent. git status --short empty. Scratch left for copy. No full backend, CI, deployment, live media, S2–S6 execution or production measurements.
