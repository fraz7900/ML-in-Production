# A7r: the last narrow repair of the search and of the open profile (T-052, T-054)

Branch `agent/T-051-a7r-search-profile` from `de22ac49` (the joined app). One slice, at most about 250 changed lines without tests. Read `docs/project-map.md`, `docs/lessons.md` Parts C and D, `ship/decisions.md` D-269, D-533, D-549, and `data/reviews/t052-last4-opus-r3.json`, `t054-last4-opus-r3.json` in the main checkout (read only). Reproductions: `ship/reports/review-artifacts/T-051/last4-opus/app-last-q/q/`.

**After this pass there is no further one: what is still wrong then goes to the user as a question.** So do exactly these points, and nothing else.

| Point | What must be true afterwards |
|---|---|
| F-T-052-497 (MAJOR) | A next page is added only to the list whose end it was asked for: if the list on the screen has another end (`nextCursor`) by now, the page is dropped, and `pages` does not grow |
| F-T-052-536 | "browsing" ends only when the NEWEST browsing has answered. When a refresh answers and the list has become longer in the meantime, its answer is dropped: a longer list is left alone (D-533) |
| F-T-054-136 | After `conflict`, the list of requests that is read anyway decides the sentence. A pending request FROM this person: "They've already asked you. Answer under Requests." My own pending request: the sentence of today. Neither: "You're already connected, or a request is open. Look under Requests and Chats." |
| 137 | When the list says that my request stands, an older error is replaced by the sentence of the sent request |
| 138 | On a profile that stays open, the hello does not come back when my request has been accepted |
| 75, 139, 457 | Tests that notice: the size limit of the tab words (`maxFontSizeMultiplier`, SignedInApp.tsx); p2, p6, p7, p8, p11, p13; d10 and d11. The faults are in `app-last-q/faults4.js`. d1, d2, d4, d6, d13: only if a test is short |

**Order**
1. First commit: the reproductions as red tests in `apps/mobile/__tests__/` (`hole.test.ts` S3 and "every order of 3 readings"; `asked.test.ts` A4, A5, A6, A8; `accepted.test.ts`), run and seen red. They stay unchanged in the repair. If a sentence of a reproduction differs from the table, the table wins; say so.
2. Then the repair. Older tests are not changed without the orchestrator's yes.
3. Each fault of the last row and one for each new line, planted ONE BY ONE and taken back, with a table: fault, test that turned red. "Not run" is an honest entry.
4. The test files of the changed screens, typecheck, lint, `scripts/check.sh`. No full app run; the joining does that. Split what is independent, at most 3 workers.

**Rules:** no change in `packages/shared` or in the server. Short plain commands: no heredoc, no `sed`/`perl`, no variable in a redirect (also not `$OLDPWD`), no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported with code and command and not walked around. No fetch, install, container, pull request; push only your own branch. The repository is public: no personal or cost details.
Read-back first (five lines: goal, larger feature, what not to touch, what depends on it, what you do not know), then wait for "go".

**Added by the Astra review of `de22ac49`:** (the orchestrator fills this in before the start)
