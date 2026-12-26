# A7r and A7s: the last narrow repair of the app for the first test (T-048, T-052, T-054, T-055)

Two slices, two builders, two folders, both from `de22ac49` (the joined app). My message names yours. Read `docs/project-map.md`, `docs/lessons.md` Parts C and D, `ship/decisions.md` D-269, D-533, D-538, D-540, D-549, and in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `data/reviews/`: `t048-`, `t052-`, `t054-`, `t055-last3-astra-r2.json` (S) and `t052-`, `t054-last4-opus-r3.json` (O). Reproductions: `ship/reports/review-artifacts/T-051/last3-astra/app-last-q/q/` (S, start at its README) and `last4-opus/app-last-q/q/` (O).

**After this pass there is no further one: a MAJOR that is still open then goes to the user as a question.** So do exactly these points, and nothing else. No change in `packages/shared` or in the server.

## A7r, branch `agent/T-051-a7r-search-profile`: DiscoveryScreen, ProfileScreen, ProfileSetupScreen, the landing

| Point | What must be true afterwards |
|---|---|
| F-T-052-497 = 516 (MAJOR) | A next page is added only to the list whose end it was asked for: if the list on the screen has another end (`nextCursor`) by now, the page is dropped and `pages` does not grow |
| F-T-052-536 | "browsing" ends only when the NEWEST browsing has answered. When a refresh answers and the list has become longer in the meantime, its answer is dropped (D-533) |
| F-T-054-73 (MAJOR) | What was sent in this sign-in is remembered in memory (person, and that a request of mine is pending), so a second visit offers nothing while the list is loading or cannot be read. Only a list that was asked for after the sending and does not hold the request any more takes that back. Signing out empties it. For somebody to whom nothing was sent, a list that loads or fails blocks nothing: the server refuses a second request |
| F-T-054-136 = 121 | After `conflict` the list that is read anyway decides the sentence. A pending request FROM this person: "They've already asked you. Answer under Requests." My own pending request: the sentence of today. Neither or not known: "You're already connected, or a request is open. Look under Requests and Chats." |
| 137 | When the list says that my request stands, an older error is replaced by the sentence of the sent request |
| 138 | On a profile that stays open, the hello does not come back when my request was accepted |
| F-T-055-206 (MAJOR) | Android's Back in the same turn as Save waits like every other: read `saving.current`, not the drawn state; the same for a change of tab |
| F-T-052-518 | After an acceptance whose first reading of the friends failed, nothing opens a chat later by surprise |
| 75, 139 | Tests that notice: `maxFontSizeMultiplier` of the tab words; p2, p6, p7, p8, p11, p13 of O's `faults4.js` |

## A7s, branch `agent/T-051-a7s-refusal-outbox`: authController, ApiClient, safetyOutbox, practiceCard, loaderStore, ReportPanel

| Point | What must be true afterwards |
|---|---|
| F-T-048-565 and 662 (both MAJOR, two sides of one thing) | **One rule** (mine, for `client-sync.md` too): a *proof* is an `active` answer of the status or an accepted connection, whether the app is barred or not. Every request notes how many proofs there were when it was sent. A 403 `suspended` to a request that is as new as the last proof bars at once, as today. A 403 to an OLDER request bars nothing and is not forgotten either: it is doubtful, and the app asks the status at once with a NEW question (sent after this 403 arrived; one such question at a time; the 60 s floor of the watch does not hold for it). Its answer decides: suspended bars, active changes nothing. No answer: again after 5 s and after 15 s, then the watch. No clock decides anything |
| 663 | The tests use the numbers that the app really sends. The distinct case that the changed 565 test lost (accepted connection without a bar in between) comes back beside the new one, and a second real suspension after a lift |
| F-T-048-579 (MAJOR) | Drafts are kept and cleared by person, place AND message, "no message" being a place of its own. Success of one form clears only its own words. A form that opens empty may still show the words written about the same person before, but editing them changes only its own draft |
| F-T-052-517 (MAJOR) | A touch that began in the guard's time never counts, however many fingers come and go: the guard lasts until ALL touches have ended or another card stands there |
| F-T-052-519 | A silent failure that ends last does not hide the failure that a person asked for |
| F-T-052-456 | Friends and chat, too: a background refresh that fails does not put an error over a good list; a chat that is really gone still closes |
| F-T-048-628, 661, 681 | The question before Block is spoken on Android as in ConfirmScreen; a report that is received after its form was left is confirmed once, outside other forms; two activations of the red Block in one turn send once |
| 457, 566, 580 | The tests that both reviewers name, as far as they are short |

## Both
**Order:** 1. First commit: the reproductions as red tests in `apps/mobile/__tests__/`, run and seen red; they stay unchanged in the repair. If a sentence in a reproduction differs from the table, the table wins; say so. 2. The repair. Older tests are not changed without my yes. 3. The faults that the reviewers name for your points and one for each new line, planted ONE BY ONE with the test caches off or in your scratch, proven loaded, taken back; a table: fault, test that turned red, or "not run". 4. Touched test files, `client-sync.md` where its words change, typecheck, lint, `bash scripts/check.sh`. No full app run: the joining does that.
**Size:** about 250 product lines each; past 320 stop with a cut.
**Rules:** one test run at a time, at most 2 workers. Short plain commands: no heredoc, no `sed`/`perl`, no variable in a redirect (also not `$OLDPWD`), no `rm`/`mv`, no `git checkout` of files, never `npx`; files only with your edit tool; a dcg block is reported with code and command and not walked around. No fetch, install, container, pull request, force-push; push only your own branch, at least every 30 minutes. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or cost details. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Text `data/pr-t051-a7r-body.md` or `-a7s-`.
Read-back first (five lines: goal, larger feature, what not to touch, what depends on it, what you do not know), then wait for "go".
