# Astra review A2 (server): a person's own status, and deleting an account (CRITICAL, `auth/**`, `packages/shared/**`)

Read `astra-common.md` beside this file first. Database: `yaarian_astra_a2_test`. Scratch: `data/astra-a2/`. **No probes that kill connections or processes** (D-518): where you want one, describe it and I have it run.

Yaarian is a friends-first calling app. A suspended person keeps the sign-in and learns until when and why. A person can delete the account: at once, for good; to everybody else it looks as after a block; the contents are erased within 30 days by a job that comes later.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| T-053 S1a 403 instead of 401 | 650adb59..67d8a90f | F-T-053-371 to 375 | `data/t053-s1a-astra-r1.json` |
| T-053 S0 contract | 67d8a90f..b30d7248 | F-T-053-376 to 380 | `data/t053-s0-astra-r1.json` |
| T-053 S1b status route, migration 035 | b30d7248..30dc09c6 | F-T-053-381 to 385 | `data/t053-s1b-astra-r1.json` |
| T-053 S1c points | 1f5cc9e9..4ff6e61c | F-T-053-386 to 390 | `data/t053-s1c-astra-r1.json` |
| T-052 contract of the deletion | 67f35029..0351ca8b | F-T-052-231 to 235 | `data/t052-e0-astra-r1.json` |
| T-052 E4 the deletion | e79eaed1..ff248933 | F-T-052-236 to 250 | `data/t052-e4-astra-r1.json` |

**Decisions:** D-345, D-491, D-498, D-505, D-506, D-509, D-510. **Briefs:** `T-052/e4-brief.md`; the contracts themselves. **Opus results:** `t053-s0-opus-r1`, `t053-s1a-`, `t053-s1b-`, `t053-s1c-opus-r1`; `t052-e0a-opus-r1`, `t052-e0a2-opus-r2`, `t052-e0a3-opus-r1`, `t052-e0a4-opus-r1`, `t052-e4-opus-r1`.

**Questions**
1. Read `deletion.ts` and `account-status.ts` as a lawyer and as an app builder: which sentence is not kept by the server at `f6128ce2`, or can be read in two ways?
2. After a deletion: list every table and every other place (Redis, memory of the server, queues, push services, logs, LiveKit) that still holds something of the person, and who can read it until the erasing. Which of it would surprise the person after the sentences that the app shows?
3. The erasing job (E6) does not exist yet. What must be stored NOW so that it can be done rightly in 30 days (accounts that this phone closed earlier, reports, calls with others, blocks by others, a suspension that runs on)? Name what is missing.
4. Everybody else: is there any answer, event, count, order in a list or time by which a friend, a stranger, a person in a call or the reporter could tell a deletion from a block? Think of lists with paging, unread numbers, a search that returns fewer, a handle that stays taken.
5. The same person, other phones, other sign-ins, a second deletion, a registration at the same moment, a staff act at the same moment: read the locks and say which pair of acts was never tried by the Opus reviews.
6. 401, 403 and 503 for every route and every state of the account at `f6128ce2`: one table; is any cell wrong?
