# T-055 slices 1 and 2: bio and question at the server, and what staff see

Spec: `tasks/T-055.md` in the main checkout (`/home/fraz79/projects/paseo-trial-repo`, read only). The contract is `agent/T-055-0-contract` (base `0d21de63`, no other change); merge it plainly. You never change `packages/shared/**`; if the contract cannot stand, stop and tell me.

## Slice 1: `agent/T-055-b1-server` (base: see my message)
1. **Migration `040_bio_and_opener.sql`** (039 belongs to the invitation codes, gaps are allowed): `accounts.bio`, empty when there is none, with a bound at the database; the question on the friendship (prompt, language or interest, who asked), all together or none; the bio kept with a report. Only additions, safe on a filled table, no long lock; say what a version before it does with the new columns.
2. **Profile:** `ProfileUpdate` of the contract takes the place of the one in `profiles.ts`; key missing leaves the bio, `null` empties it. Every route that gives a card gives the bio by the same rules of who sees it (`visibleProfileSql`): own profile, other profile, discovery. The practice request's card: look what it shows today and leave it out there; say so. The rate limit for writing the profile: is there one that holds a person who changes the bio a thousand times?
3. **The opener:** on acceptance the friendship keeps the question of the request; `GET /v1/friendships` (and every other place that gives a friendship, events too) carries it for both people. Two requests that cross, an acceptance twice, a new friendship after an unfriending: the right one or none.
4. **A report from the profile** keeps the bio of that moment, in the same transaction, for as long as the report; preserved and expired as the rest of its evidence. A report from a chat or a call does not.
5. The list for the erasing job: write into the text which word each new column gets (`T-052/e6-design.md`, section 3): the bio is emptied, the opener goes with the friendship, the copy lives with the report.
6. No bio in a log line, in an error, in an event or a push.

## Slice 2: `agent/T-055-b2-staff` from slice 1
1. The report's screen shows the kept bio and the present one, both through `framed` (the type that the compiler asks for), and says if they differ.
2. A new act "empty the bio": asked once, one transaction, one line in the staff log (a new action; D-498: who acted, which account, when, never the text and never who reported); the answers as for the other acts (`done`, `already`, `no_living_account`, `busy`, `unsure`, `not_stored`). The person can write a new one; suspending is the answer if they do it again.
3. The README's part for the reader: when to empty, when to suspend.

The bio of a person who deleted the account is not shown any more in the reading screens except as the copy in a report.

First commit of each slice: tests, red. At most 350 lines each; past 420 cut. Own test database `yaarian_t055_test`. Rules for commands and the way to finish as in `T-053/k3-brief.md`; the full backend suite once at the end of each (`--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`), as a background command. Faults of your own, each red. Texts `data/pr-t055-b1-body.md`, `data/pr-t055-b2-body.md`. Open cases: collect while reading, then stop once with options and your recommendation.
