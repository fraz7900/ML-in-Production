# T-041 S6e1: my own switch "practice requests"

Yaarian is a friends-first calling app. One person can ask another for a practice call (switched off in the database). Somebody who does not want to be asked gets a switch of their own: off means that new requests are stored but never shown to them ("held"), and the asker cannot tell it from no answer. Friends' calls still ring.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/t041-s6-design.md` sections 3 (hidden reasons), 5 (own state), 8, 11 (S6e1), 12, 13 row S6e1; the contract that I have just written (`packages/shared/src/talk.ts`: `PracticeOwnState.requestsOn`, `PracticeSettings`, with their comments: they are the rules); `data/reviews/t041-s6f-opus-r1.json`. In the code: `services/backend/src/talk/{facts,routes,reads,retention}.ts`, how `receiveCalls` is stored and changed (its route, limits, events), `migrations/`.

**Your folder** stays; it is on `agent/T-041-s6e1-0-setting-contract` (my contract commit on top of `01622cff`, the accept). **Branch:** new `agent/T-041-s6e1-setting` from it. **First commit:** the ordinary merge of your own S6f head `cad928ee` (one small conflict in `config.ts`: both lines stay). Another agent works at the same time on the yes (`talk/accept*.ts`, `talk/accept.test.ts`, `calls/practice-start.ts`, `talk/end.ts` a little): keep out of these.

1. **Second commit, the open points of S6f:** 2126 (rows whose end is later than their start), 2127 (the configured hours reach the deletion).
2. **Migration** with the next free number (say which; nothing else may use it): `accounts.practice_requests boolean NOT NULL DEFAULT true`, and the partial index for the deletion (2128). Think about the lock that it takes on `accounts` in a running server, and about an old server beside the new schema.
3. **`PUT /v1/me/practice`** (`PracticeSettings`), answered with `PracticeOwnState`; `GET` shows `requestsOn`. Same limits, `no-store`, 401 and strictness as its neighbours; allowed also when practice is off or I am barred (then `state` says so). A closed account: 401 as everywhere.
4. **Off = held**, for a friend's request too, read in the ONE statement of the facts at the create, after the locks. It does not matter at the accept. An open request that I was already shown stays.
5. **Nothing tells the asker:** reply, event, reads and the end are the same as with no answer, also beside every other hidden reason (the twin test gets this reason).
6. **Tests**, each with one deliberate fault that turns it red; the change while a create waits for the locks (the later value counts).

About 290 lines without the merge; past 350 tell me; more than 400 stop and show me the cut. Count BEFORE you write the last tests. CRITICAL (`talk/**`). No further change in `packages/shared`: if the contract does not fit, stop and tell me.
Checks, commands (no heredoc, no variable in a redirect, no `git show … >`), scratch, text (`data/pr-t041-s6e1-body.md`) and finish as in `s6f-brief.md`. One full backend suite at the end, only when no other runs (look first and in the middle), `test:e2e` once.
