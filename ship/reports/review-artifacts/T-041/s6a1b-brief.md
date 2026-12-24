# T-041 S6a1b: asking somebody (the create)

Yaarian is a friends-first calling app. This slice adds the first route of practice calls: `POST /v1/talk-requests`. The switch in the database is off, so every ask is answered with `practice_off` until much later.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/t041-s6-design.md` (revision 5 with [R5b]): sections 3, 5, **8 whole**, 9 "Locks", 12 tests 2, 4, 4b, 5, 6b, 6c, 13; the designer's trial `s6-design-rev5/trial/` (`requests.ts`, `races.ts`: how the orders are forced); the contract at `39b974ee`; `data/reviews/t041-s6a1a-opus-r1.json` with `s6a1a-opus-r1/missing.probe.ts`; `data/reviews/t041-s6-design-rev5-opus.json` (1790: the probe that says "somebody waits" must know ALL connections); `docs/lessons.md`.

**Branch:** new `agent/T-041-s6a1b-create` from `3a834cb9` (your S6a1a), then merge `4326f222` (the joined server trunk S5g; ordinary merge; its review is running). `npm run build:shared` afterwards.

1. **First commit after the merge: the missing tests of S6a1a** (F-T-041-1901 to 1903): the reviewer's cases, made to fit `talk/facts.test.ts`.
2. **`talk/routes.ts`: `POST /v1/talk-requests`** as in section 8, steps 1 to 6, in exactly this order: sign-in; 400 for oneself; the limit for each minute; a first snapshot (repeat of the key, own state, the other person) so that a refused person waits for nobody; then the transaction: pair key shared, talk keys, the rows of step 3 without `SKIP LOCKED`, one statement with all facts (S6a1a), the run-out rows become `expired`, the INSERT with `ON CONFLICT DO NOTHING`, commit; after the commit the events. Nothing that can wait comes after the facts. No inserted row is a fault: 503 with `talk_insert_met_row`.
3. **Replies** as in section 5: 201, 200 for a repeat, each refusal with its word and status, `cache-control: private, no-store`; the log word never in the reply. **A held request answers exactly like a shown one.** Events: `talk.request.received` to the person asked only if it is not held; `talk.request.updated` for the run-out ones as the contract says.
4. **Not in this slice, and known:** the 3 places and the common limit of 2 seconds (S6a1c, directly after it). Say so in the text.
5. **Tests**, each red first or with its named mutant: 2, 4, 4b (without the part that needs a real sweep of requests: there is none yet; hold and roll back the row by hand), 5 (without the 23-hour setting, that is S6f), 6b, 6c. The orders are forced with locks and seen in `pg_locks`, never with sleeps. The two answers "held" and "shown" compared byte for byte, headers too.

About 350 lines without the merge and the first commit; past 430 tell me at that moment. If the function has a name that the lock scan mistakes (you saw it with `create`), choose another. CRITICAL (`talk/**`).

Everything else (checks, commands, scratch, the user's phone test, text, finish) as in `s6a0-brief.md`; tools only from `node_modules/.bin`; `npm run test:e2e` once before the last push; at the end one full backend suite without asking again, with the usual look for other suites first. Text `data/pr-t041-s6a1b-body.md`.
