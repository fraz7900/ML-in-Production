# J3e: the server must be able to stop (T-051 J3d, repair)

Part of: the server for the first small test (`docs/project-map.md`). Task T-051. Branch `agent/T-051-j3d-small-points`, on top of its head `4b9f3e6e` (same branch, no new one). Reviews of J3d: `data/reviews/t051-j3d-s-r1.json` (Astra) and `t051-j3d-o-r1.json` (Opus) in the main checkout `/home/fraz79/projects/paseo-trial-repo`, read only; reproduction `ship/reports/review-artifacts/T-051/srv3-s/stop.mts`. Read `docs/lessons.md` Parts C and D, D-549 in `ship/decisions.md`.

**What is wrong (480, MAJOR, a step back that J3d brought).** The connection that listens for ended sessions is now given back in an `onClose` hook in `delivery.ts`. The last registered `onClose` hook runs first, so the one in `app.ts` comes before it, ends the server's own pools and waits for exactly that connection. After one events socket the server never finishes stopping: over 61 s, before J3d 14 ms. The tests miss it because they hand the server a pool of their own.

| Id | What must be true |
|---|---|
| 480 (MAJOR) | A stop gives the listening connection back before, or while, the pools end. After a healthy events socket the stop is done in under 2 s |
| 463 | Still true afterwards: two slow `LISTEN` answers (11.6 s each) make the stop neither fail nor hang; it ends within the 60 s of the README. No new connection is taken once a stop has begun; nothing is left unhandled |
| 481 | Tests that notice both: the server with ITS OWN pools (no `pool` or `pools` handed in) and an open events socket, `close()` awaited with a limit; and an answer nobody reads, cut at the stop |

Proposal, not an order: in `delivery.ts` start the giving back in `preClose` without waiting for it (`close()` marks it closed at once and waits for a connecting that is under way), and let the end of the pools wait for it. Say it if you find something better. Measure how Fastify limits the time of each hook before you choose.

**First commit: red tests** (healthy, slow, unread answer), each shown red for the right reason. For the slow case use a pool wrapper as in `stop.mts`; shorten its waiting only if the case stays the same and say how. **Then the repair.** Older tests stay as they are.
**Faults, one by one** with vitest's file cache off, proven loaded, taken back, in a table: the giving back moved to `onClose` again; no giving back at all; the mark at the start of the stop left out; the cut of the upgraded connections left out.
**Size:** under 15 product lines; past 30 stop and tell me.
**Do not touch:** `src/staff/**`, `src/auth/small-clean*`, `friends.ts`, contract, migrations, the limits themselves (30 s, 60 s).
**Rules:** own test database `yaarian_j3e_test` on 127.0.0.1, dropped by you by its full name at the end; no killing of connections or processes that are not yours; no container, install, fetch, PR or full run. Plain short commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block: stop and report the code and the command. One test run at a time, one worker. Checks: `src/upgrade.test.ts`, the tests of events and delivery, `src/auth/revocations*`, lock scans, typecheck, lint of touched files. Public repository: no personal, cost or tester details. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Push. Text `data/pr-t051-j3e-body.md`, "not verified" first.
Read-back first (five lines: the goal; the larger feature; what you must not touch; what depends on it; what you do not know), then wait for "go".
