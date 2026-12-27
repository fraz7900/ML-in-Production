# J5b reading at 701b94a2

**Staff.** A comparison against `aff002ca` returned no differences under `services/backend/src/staff/`.
The notice regressions are covered at `k3p-notice.test.ts:61` (840), `k3o-once.test.ts:132` (841/792), `k3o-once.test.ts:46` (790), and `k3n-repro.test.ts:49` (780).

**Lock scan.** The production scan returned zero violations, including the staff source files.
The bio tombstone predicate at `src/staff/decide.ts:219` matches the exact exception at `src/lock-sites.ts:668`.

**Migrations.** J5b adds no migration. The 41 files have unique numbers and the 28 table definitions have distinct names.
`src/db.ts:224` reads the files in sorted order. `src/build.test.ts:108` compares the complete applied filename list with the migration directory.

**Contract.** The shared tree is identical to J5a's, and `4967cfd0` is an ancestor of J5b.
The reviewed shared bio contract is at `packages/shared/src/bio.ts:200`.

**Staff and erasing.** Staff uses the tombstone to classify account and friendship state and reads report evidence from the report row.
See `src/staff/read.ts:94`, `src/staff/decide.ts:199`, and `src/staff/report.ts:115`. The staff decision deadline is at `src/staff/decide.ts:21` and `:54`; chat erasing uses a separate bounded transaction at `src/safety/erase/chat-step.ts:22` and `:69`.

**Logs and build.** Both maintenance jobs register their notice codes at `src/logging.ts:13`.
The staff and erase command entries each appear once at `tsconfig.build.json:7` and `scripts/check-image.ts:110`.
