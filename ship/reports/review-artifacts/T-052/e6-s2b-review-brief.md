# Review: T-052 E6 part 2, slice S2b (the profile step)

You are a fresh reviewer; you did not write this. CRITICAL slice (`safety/**`, `auth/**`, a migration on `accounts`): one Opus and one Astra review at the same head.

**Head:** named in my go, on `agent/T-052-s2b-profile-step`. **Base:** `4a271561ee249080401f25be70235ce1a3e04e5a` (S2a, under its own review; what S1 and S2a contain is out of your diff). At most 350 changed lines.

**Read:** `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` part D, `docs/review-protocol.md`; in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/`: `e6-s2-brief.md` (part S2b and "Both": what was asked), `e6-design.md` sections 2, 3, 5, 6 and 9, `e6-s2b-build/pr.md` and its logs (only after your own first look). The rules of work are in `e6-s1-review-brief.md` from "**Findings:**" on; they hold here, with the ids, names and the database below.

**Decided:** the step has no caller (`ERASING=all` stays refused, S6 wires it up); work may begin 672 hours after the earlier end, measured by the line and by the database's clock; `status`, `suspended_until`, `status_reason`, `install_hash`, `handle` and `line_id` stay; a report of the account counts as use only while it is kept, and does not raise `used`; the one exact form in `email-confirmed-at.test.ts` is approved by me.

## Questions
1. **Can it erase somebody it must not?** An account that is open, only suspended, closed for less than 672 hours, or alive after staff lifted a bar. Wrong clock, a line standing still or missing, line or clock moving inside the call, `asked_at` and `closed_at` in either order or one of them missing.
2. **Can an account that is due never be erased?** Every state the real routes and staff commands can leave an account in (not rows made up in a test): does the new check on `accounts` refuse the step's own UPDATE for any of them, also one that was already in the database before migration 044? Which columns does the check ask for that the step does not itself empty?
3. **Can something stay or come back?** Every writer to an account row, also one that began before the step and commits after it, a staff lift, a bar, a replacement by a new account of the same line, a retry of an old request. Real connections, both orders. What does a write that breaks the check answer, and to whom?
4. **`used`:** compare the answer AND the number of the limit before and after the step for every kind of account today's rule distinguishes: seen profile, sent, held, accepted, declined, cancelled, closed, barred, lifted, reports kept and gone, requests deleted later (S3 will delete old ones). Can a person get round the limit, or be refused, only because the step ran?
5. **Who reads an erased account** and falls over an empty `terms_version`, or shows it differently from an account that is merely closed: staff commands, blocks, chats, calls, reports, discovery, sign-in, export or count queries.
6. **Locks and waiting:** the account key against every other holder; short limits; what does the caller see when a limit runs out (S6 will loop over it)? Migration 044 on a filled table: how long is `accounts` closed to others, and is what pr.md says of each statement true?
7. **Do the map, the check and the statement say the same?** A new column on `accounts`: what turns red?
8. **Tests:** plant faults of your own, one at a time, and prove each was loaded. Do the assertions changed after the red commit still say at least what they said there?

**Checks:** `src/safety/**`, `src/auth/**`, `src/staff/**`, `src/lock-sites*.test.ts`, `src/email-confirmed-at.test.ts`, every test whose name holds "migration", typecheck, lint. The whole server suite is mine.

**Ids:** Opus F-T-052-1400 to 1419, Astra F-T-052-1420 to 1439. **Databases:** `yaarian_t052s2bo_test` (Opus), `yaarian_t052s2ba_test` (Astra), and the second one that S1's guard makes beside it (`yaarian_t052s2bo_guard_test`, `yaarian_t052s2ba_guard_test`); dropped at the end, each with one plain command, program, script and name written out, no variables, no chain (it can take minutes, that is no hang). **Scratch:** `data/t052-s2b-o/` or `data/t052-s2b-a/`, with `result.json`. Leave it until I have copied it.

First the read-back in five lines, then stop and wait for my go.
