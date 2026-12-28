# Review of T-052 E6 part 2, slice T3, after its small repair (round 2)

You are a fresh reviewer; you did not write this and reviewed no earlier round. CRITICAL slice (`rooms/**`): one Opus and one Astra at the
same head. Opus reviews the delta; Astra has not seen this slice yet and reviews the whole of it.

- **Head:** the full id is in my message. Branch `agent/T-052-t3-room-without-call`. It contains slice T1
  (`09bc5e81b64b9492c1df252bdde52e85fc13d47e`), which has its own reviews.
- **The whole slice:** `git diff 09bc5e81b64b9492c1df252bdde52e85fc13d47e <head>`, about 510 lines added, 400 of them tests.
- **The delta:** `git diff 9cfd47da6d2f7d2a0bad24d2fef1f6889c165b66 <head>`, about 160 lines added, 125 of them tests.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part D,
`docs/review-protocol.md`; in `ship/reports/review-artifacts/T-052/`: `e6-t3-review-brief.md` (round 1: its eight questions hold for Astra in
full; question 5 is answered by the new order below), `e6-t3-brief.md` (eight rules), `e6-design.md` section 5 "A room whose call is gone",
`e6-t3-r1-opus/result.json` (F-T-052-1130 to 1134), `e6-t3-fix1-brief.md` (what the repair had to do), `e6-t3-fix1/pr.md` (what the builder
says; check it).

**Decided already:** the order of a pass (one due check, seven due removals, two more due checks, then the rest; joins before `room_started`
everywhere; an old erased room may wait while joins fill a pass); two rows for one swept participant of an erased call do no harm; the
closing of a join is stored once per room SID and a conflict does nothing; the size of the slice; a join whose decision fails for a database
error removes the person without storing a closing, as before.

**Your work**
1. 1130, 1131, 1132, 1133, 1134: fixed, not fixed, or fixed with a new fault.
2. **The order.** Take numbers again with refusing removals, old rooms and joins. Can any kind of row now wait for ever, or much longer than
   at `9cfd47da` and than on the base? Is every due row still taken in the end, with rows that come back every pass? Two servers at once?
3. **The stored closing.** Can it close a room that is not the erased call's: a live call, another name, a room made again? Is it stored when,
   and only when, the refusal of the join is committed? Does the webhook answer as quickly as before, and what does LiveKit's retry of the
   same event do? What if the room's SID is empty?
4. **The two removals.** Do both end, also when one of them has a replacement connection or fails for ever; is the alert raised once or twice?
5. **The operator's text.** Run the query on an erased room that stays, on a room of a call that is there, and with nothing stuck. Can an
   operator who follows the page do harm to a live call? Does it show anything the page did not show before?
6. Rules 1 to 8 of `e6-t3-brief.md`, above all: no live call loses its room; no lock while LiveKit is asked; nothing new in a log.
7. `9cfd47da` to head: were cases or assertions taken out or made weaker? One expected order changed (approved): does the test still hold
   that a removal is made in the first pass?

**Faults:** at least three of your own, one at a time, loaded for certain (`--no-fsModuleCache`; a red shows an AssertionError and a count of
tests). Not the twelve of the builder's table.
**Checks:** as in `e6-t3-review-brief.md`. The whole server suite is run by me. At the end drop your own test database by full name with one
plain command: program, script and name written out, no variable, no chain (the command guard stops anything else, and then it stays for
the user). `DROP DATABASE` can take minutes here: one drop, wait for it, end nobody's connection.

**Findings, rules of work, read-back and form of the report:** as in `e6-s1-review-brief.md` beside this file, from "**Findings:**" to the
end. Ids, scratch folder and database as my message says. First the read-back in five lines, then stop and wait for my go.

## Added for Astra, 2026-12-27
The Opus delta review of this head is a PASS (T-052.97, evidence `e6-t3-r2-opus/`, read it only after your own first pass). Known and open MINOR, do not report again: F-T-052-1135 (one more pending removal per failing sweep of an erased call), 1136 (the operator's query should also ask that `call_refs` knows the name), 1137 (no test holds the closing to a committed refusal of an erased call). Your ids: F-T-052-1150 to 1169.
