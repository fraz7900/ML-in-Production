# T-053 K2b: the running server hears of a decision made by a command, and tells the others as after a block (D-503)

K2 (`8452e3f5`) ends the open requests of a suspended or banned person in the database. Made by another process, the events for the other people are lost: they see it only when their app loads anew, later than after a block, and could tell the two apart. This slice closes that gap. The staff command (K3) is not used before.

**Read:** `staff/decide.ts`; `auth/revocations.ts` and migration 005 (how the server already hears of a changed account: one LISTEN connection, what happens when it breaks and comes back); `delivery.ts` (`change`, `Deliver`, the queue, what a dropped delivery does); `friends.ts` (`endRequestsOf`) and `talk/end.ts` with the events they send; your own test that holds the gap.
**Branch:** `agent/T-053-k2b-tell-the-server` from `8452e3f5`, same folder.

1. **The decision says it in its own transaction** (`pg_notify`): the kind and the id of each request that it ended, nothing else: no account, no reason, no status. Rolled back: nothing is said. More ids than one message takes: several messages.
2. **The server listens on the connection it has for this** (no second one: `config.ts` counts them), reads the rows anew and sends exactly the events that a block sends, to exactly the people a block tells, once each. What it reads decides, not the message: an unknown id, a request that is open, a malformed or foreign message do nothing and end nothing. Whoever can write to that channel can at most repeat a true event.
3. **A decision inside the server's own process** (tests, a later loop) does not send everything twice.
4. **The server was away, or its connection broke at that moment:** the message is lost, as every event may be (M1: events are hints, apps load anew when they connect). One sentence in the README; nothing is stored for it.
5. **The proof:** the other person's socket gets the same events, in the same order and form, as after a block, for both kinds of request and both directions, and in about the same time (say what you measured). This time with a REAL second process: a small script in the test starts the decision with `node`, as the command will. Your test of the gap is turned round.
6. Nothing in a log says that somebody was suspended, beyond what is logged for a block.

CRITICAL care (`auth/**` if you touch `revocations.ts`). At most about 180 lines; past 260 stop with the cut. No migration (stop and show me if you need one), no change in `packages/shared`.
Checks: your tests, `staff/**`, `auth/**`, delivery, friends, talk, the lock scans, typecheck, lint, `check.sh`; the full backend suite once when no other runs. The rules for commands and the way to finish are those of `k1-brief.md` (no `git checkout` of single files either); faults with proof that each has loaded. Text `data/pr-t053-k2b-body.md`.
