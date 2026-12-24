# Review: T-041 S7 P1 and P2a (the app learns the words, requests and calls of practice), fresh Opus, round 1

Yaarian is a friends-first calling app. The server can let one person ask another for a practice call (switched off). These two slices teach the phone app to send the requests and read the answers. No screen, no timer, no joining. You wrote none of it.

**Read:** `docs/review-protocol.md`, `PROJECT.md` ("yaarian": privacy, call rules), `docs/threat-model.md`; in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `ship/reports/review-artifacts/T-041/`: `t041-s7-screens-design.md` sections 0, 2.1 rules 1 to 4, 3, 5, 6 and 6.1 (rows P1, P2a); `t041-s6-design.md` sections 3 and 5; the briefs `s7-p1-brief.md`, `s7-p2a-brief.md`; the texts `pr-t041-s7-p1-body.md`, `pr-t041-s7-p2a-body.md` (claims to be checked); D-260, D-477, D-478 in `ship/decisions.md`. The server for comparison: `git show 01622cff:projects/yaarian/services/backend/src/talk/<file>`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus`: `git switch --detach 788df73f`, `npm run build:shared` in `projects/yaarian`. Files of others there (`.s3f-*`, `apps/mobile/.s3f-keep`) stay as they are.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P1 | 467b360b..24c032f8 (467b360b is the plain merge of 9338b127 and 39b974ee: check that it is one) | F-T-041-2101 to 2110 | `data/t041-s7-p1-opus-r1.json` |
| P2a | 24c032f8..788df73f | F-T-041-2111 to 2125 | `data/t041-s7-p2a-opus-r1.json` |

**Look hardest at**
1. **App against server:** paths, methods, header, bodies and every answer of the server at `01622cff`, one by one. Would a real answer be refused, or a wrong one be taken?
2. **`PracticeFailure`:** does each real refusal end in the right word? 401, 426, 5xx with and without a body, a proxy's page, no answer, broken off after 10 s, unreadable success. What does the session do on 401 while such a request is under way?
3. **Privacy:** nothing of a request, name, id or reply in a log or an error text; an extra field from a newer server is dropped and never shown or logged (D-260).
4. **The key:** never a weak or fixed one, never sent when the source fails.
5. **Friend calls are unchanged:** the shared code (`CallReads`, `callApi.ts`, `unknownFields.test.ts`) keeps its old promises; the widened exception in that test is not too wide.
6. **The switch** is off, and nothing here can reach a user.
7. **Do the tests hold what the texts promise?** Faults of your own, own jest cache folder for each. P2a's tests were written after the code.

**Checks:** the slices' tests, their neighbours, typecheck, lint. The full app run once at the end, alone.
**Commands:** short plain ones; tools only from `node_modules/.bin`, never `npx`; no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p1-opus-r1/` at the root of your folder; leave it there, I copy it first. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as in `data/reviews/t041-s6b2-opus-r1.json` (`summary`, `findings`; status open; `decision` null). A BLOCKER or MAJOR needs a saved reproduction.
Do not stop for a read-back: start, and finish with a verdict for each slice, one line for each finding, your answers to 1 to 7, what you did not verify.
