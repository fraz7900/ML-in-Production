# Astra review A4 (server): what staff decide, and the log (CRITICAL care)

Read `astra-common.md` beside this file first. Database: `yaarian_astra_a4_test`. Scratch: `data/astra-a4/`. **No probes that kill connections or processes** (D-518): where you want one, describe it and I have it run.

Yaarian is a friends-first calling app. One person reads reports and can suspend, ban, lift, preserve and close, with a command that is being built on these functions. Two promises: nobody else can tell a suspension from a block, and the log that nobody can change never says who was reported.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| T-053 K1 results, staff log, migration 037 | fa3b50b8..3fecd309 | F-T-053-391 to 400 | `data/t053-k1-astra-r1.json` |
| T-053 K2 decisions | 4f9a1b98..8452e3f5 | F-T-053-401 to 410 | `data/t053-k2-astra-r1.json` |
| T-053 K2b the server hears of it | 8452e3f5..7c7fb6df | F-T-053-411 to 415 | `data/t053-k2b-astra-r1.json` |
| T-053 K2c nobody can tell | 7c7fb6df..e4cf6298 | F-T-053-416 to 425 | `data/t053-k2c-astra-r1.json` |
| T-053 K2d for the command | e4cf6298..4ed532f9 | F-T-053-426 to 430 | `data/t053-k2d-astra-r1.json` |
| T-053 K2e own test database | 4ed532f9..e0d998a5 | F-T-053-431 to 433 | `data/t053-k2e-astra-r1.json` |
| T-053 S6b safe text | 4ff6e61c..98aa54ed | F-T-053-434 to 440 | `data/t053-s6b-astra-r1.json` |

**Decisions:** D-491, D-494, D-498, D-503, D-504, D-509, D-513, D-515. **Briefs:** `T-053/k1-brief.md`, `k1-fix-brief.md`, `k2-brief.md`, `k2b-brief.md`, `k2c-brief.md`, `s6b-brief.md`, `s6b-fix-brief.md`. **Opus results:** `t053-k1-opus-r1`, `-r2`; `t053-k2-`, `k2b-`, `k2c-`, `k2d-`, `k2e-opus-r1`; `t053-s6b-opus-r1` to `r3`. Known and accepted: F-T-053-286, 287 (differences below a second at the end of a call).

**Questions**
1. The second promise over a year: join everything that stays (the log, account rows, erasure rows, backups, the server's log lines, the order of ids) and say whether a reported or a reporting person can be named after the report has gone. The nearness in time of two lines is known.
2. The first promise over days: a friend, a stranger, a reporter, the reported person and the reader, before, during and after a suspension of a week, a ban, a lift; every push, badge, count, list order, discovery result, call history. Which of them did nobody compare with a block?
3. A decision that is right in the database and wrong in the world: the person has another phone or account; the reader takes the wrong person; two readers later; a lift after a deletion; a ban of somebody who is in a call with the reader.
4. The channel between the command and the server, and the pass that ends calls: what happens on a day with 1,000 decisions, or with none for a month; after a restart of the database; with two servers by mistake?
5. `not_stored`, `unsure`, `busy`: read every path from the database's errors to the word. Is there one that says `not_stored` although it may be stored?
6. Safe text: a terminal other than the one it was measured in (Windows Terminal, a web console, a phone's SSH app), right-to-left text beside the frame, very long words: can a reader be misled?
