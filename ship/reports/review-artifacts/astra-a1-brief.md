# Astra review A1: who comes in, and closing an account (CRITICAL, `auth/**`, `packages/shared/**`)

Read `astra-common.md` beside this file first. Database: `yaarian_astra_a1_test`. Scratch: `data/astra-a1/`.

Yaarian is a friends-first calling app. For the first outside test a new phone gets in only with an invitation code; one function closes an account for a registration that replaces it, a deletion, a staff command.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| T-051 contract (access) | 4ff6e61c..67f35029 | F-T-051-221 to 225 | `data/t051-h10-0-astra-r1.json` |
| T-051 H10 invitations | fa3b50b8..ee828a18 | F-T-051-226 to 235 | `data/t051-h10-astra-r1.json` |
| T-052 E2 one closing function | 4ff6e61c..fa3b50b8 | F-T-052-211 to 220 | `data/t052-e2-astra-r1.json` |
| T-052 E2b safe for its callers | ee828a18..a405dccc | F-T-052-221 to 225 | `data/t052-e2b-astra-r1.json` |
| T-052 E2c last points | 7c7fb6df..e79eaed1 | F-T-052-226 to 230 | `data/t052-e2c-astra-r1.json` |

**Decisions:** D-349, D-350, D-356 (blocks go on with the phone), D-496, D-501, D-502, D-505, D-509. **Briefs:** `T-051/h10-brief.md`, `h10-fix-brief.md`; `T-052/e2-brief.md`, `e2b-brief.md`, `e2c-brief.md`. **Opus results:** `t051-h10-0-opus-r1`, `t051-h10-0b-opus-r2`, `t051-h10-opus-r1`, `-r2`; `t052-e2-opus-r1`, `t052-e2b-opus-r1`, `t052-e2c-opus-r1`.

**Questions**
1. A person without a code, with any number of phones, requests and minutes: is there any way in, or any way to keep people with a code out, that the reviews did not name (known: the shared 120 registrations a minute)?
2. One code, many phones, a server that dies at any statement, a database that answers late: can a code be used twice, lost, or tell somebody anything about a person?
3. The registration with everything at once: code, question about the old account, handle taken, three used accounts, suspended phone, an app that is too old, the 5 s budget. Is every combination answered as the contracts say, and is every sentence of `access.ts` true at `f6128ce2`?
4. Closing: every caller there is now (registration, deletion, staff lift of a deleted account): the right lock, order, rollback, events; can an account be closed that should live, or live on that should be closed? What would the next caller (a staff command that closes at the person's wish, a code linked to a closed account) trip over?
5. The proof of the lock (`AccountKey`) and the budget mark: does the whole of it hold for a pool under load, retries, savepoints; does it make any ordinary path slower or fragile?
6. Migrations 036 and the trunk's others on a database with real age (closed accounts without a line, old rows).
