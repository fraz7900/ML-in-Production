# Yaarian lessons: what 541 review records and 223 decision entries taught us

Read this before you review, design or implement. In a hurry, read Part D only. `PROJECT.md` and `docs/review-protocol.md`
win over this file. Snapshot: 2026-12-21, after PR #162 merged.

**Basis of each statement.** MEASURED = counted from `ship/reviews/*.json`, git or GitHub. READ = stated in a record that
was opened. INFERRED = our interpretation. "Gating" means severity BLOCKER or MAJOR. "Astra" and "Opus" are the two
reviewer families.

**Words used.** FU, NKU, SH and KS are the Postgres row locks `FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR SHARE` and
`FOR KEY SHARE`. An "oracle" is the part of a test that decides pass or fail. A "head" is one reviewed commit. A "restack"
is merging the new main into a reviewed branch.

---

## Part D. Checklist of failure classes (start here)

Each check is INFERRED from the example; each example was READ.

| # | Class | One-line check | Example |
|---|---|---|---|
| 1 | Lock order | List every lock per path, **including implicit foreign-key KS, table locks and migrations**, and look for a cycle with each other path. | F-T-029-2301: migration 022 deadlocks with an in-flight call POST |
| 2 | Removing a lock | For each lock you remove, name everything it silently protected (order, replay, exclusion) and what protects it now. | F-T-029-1641: dropping the account FU exposed a foreign-key deadlock |
| 3 | Stale facts across a wait | Are all facts behind a grant read in **one statement after the last wait**? Pause at each await, change one fact, resume. | F-T-029-1783: a call granted from settings read before the last wait |
| 4 | Stale generation or SID | Does each result carry the generation it was asked for, and is that compared before use? Matching by name or peer ID is not enough. | F-T-029-1784: an old empty-room probe ends a repaired call |
| 5 | Re-entrancy (client) | What if a subscriber or abort listener **synchronously** calls Block, hang-up or destroy in the middle of this function? | F-T-015-503: a subscriber redirects an accept to another call |
| 6 | Deadline budgets | Is the bound on the total, or on each wait? Add up successive waits, the COMMIT, and work before and after the timer. | F-T-030-1141: three waits, each under the limit, pass the 10 s startup deadline |
| 7 | Global timeouts | Is the new default longer than the longest legitimate hold elsewhere? | F-T-019-1541: a 7 s cap against a cleanup that may hold about 10 s |
| 8 | Consent and privacy | Compare two runs that differ only in the friend's private toggle: status, body, timing and waiting must match. | F-T-028-2044: a silent revoke changes the viewer's status code |
| 9 | Own-state refusal | Is a user whose **own** state already refuses answered before any lock, probe or RPC? | F-T-029-1781, repeated one slice later as F-T-029-1821 |
| 10 | Unknown treated as good | On an error, empty reply or unknown shape, does the code act as if the answer were "none", "allowed" or "done"? | F-T-019-401: an error object parsed as an empty participant list |
| 11 | Swallowed or mislabelled errors | Follow each error to the operator or client: is the documented code really printed? Does the catch also cover unrelated errors? | F-T-030-1101: the README names a code the program never prints |
| 12 | Weak test oracle | Remove the guard: does the test go red? Then ask which wrong output would still pass. | F-T-029-2302: token comparison ignored the signed claims |
| 13 | Vacuous test | Assert that the pause point or filter **was reached**. After a SQL change, grep tests for the old statement text. | F-T-029-1121: a filter on `FOR UPDATE` never matches after the change to NKU |
| 14 | Weakened test | Diff every changed assertion and run the **old** one against the same mutant. | F-T-019-601: 4 of 12 columns compared after a rewrite |
| 15 | Shared test state | Does a wait look at the whole database (`pg_stat_activity`, advisory keys)? Scope it to your own session. | F-T-030-1611: another suite's waiter releases the barrier |
| 16 | Built but not wired | Grep for callers. Does production code, or an operator, have a way to reach it? | F-T-030-1122: a fence called only from tests |
| 17 | Spec drift | Does the diff or brief contradict a `D-NNN`, the design table or the README? A brief does not override a decision. | F-T-012-621: a brief removed an upload that D-012 required |
| 18 | Restack or integration break | Does anything on main change what this PR assumed (start order, event types, mocks)? A PASS counts only with the full suite or CI green. | F-T-019-2381: the webhook served before main's new era barrier |
| 19 | Text-matching guards | Can the same meaning be written another way (alias, comment, quoting, line break)? Then use a parser. | F-T-022-1001: a trailing comment hides 18 lockfile entries |

---

## Part A. What Astra catches that Opus misses, and the reverse

### Counts (all MEASURED)

| | Astra | Opus |
|---|---|---|
| Review records | 282 | 259 |
| FAIL verdicts | 150 (53%) | 67 (26%) |
| Unique findings reported first: BLOCKER / MAJOR / MINOR | 27 / 282 / 201 | 7 / 72 / 412 |
| Gating by class: new / regression / pre-existing / out-of-diff | 248 / 50 / 10 / 1 | 57 / 17 / 5 / 0 |
| MINOR by class: new / regression / pre-existing / out-of-diff | 175 / 7 / 15 / 4 | 370 / 2 / 21 / 19 |

Both families reviewed the same head 226 times: both PASS 114, both FAIL 50, **Astra FAIL with Opus PASS 59**, **Astra PASS
with Opus FAIL 2**, and one Astra INCONCLUSIVE with Opus FAIL.

How to read this:
- MEASURED: 2,305 finding entries reduce to 1,001 unique IDs, because later rounds repeat earlier IDs. 132 records, mostly
  PASS or early ones with free-text findings, have no structured finding and are not in the finding counts.
- MEASURED: at 177 of those 226 heads the Astra record was written first. "Reported first" therefore favours Astra.
- READ: the same defect often has two IDs (F-T-019-2381 and F-T-019-2391). Do not add the columns to get a defect total.
- READ: part of the gap is severity, not detection. Opus saw several pnpm guard gaps as MINOR (F-T-022-302) that Astra
  reproduced as BLOCKER or MAJOR (F-T-022-401). On PR #144 it rated Astra's MAJORs as MINOR.

### Patterns Astra found first (READ, with Opus PASS at the same head unless noted)

1. **A fact changes during the last wait.** Astra pauses one step and commits a competing change. F-T-029-1783,
   F-T-029-1782. Opus called 1783 fixed in round 2 because the round-1 reproduction went red under its mutation. It had not
   tried the narrower window (D-220).
2. **Deadlocks that need three parties or an implicit lock.** F-T-029-401 (three accounts and two chats, while Opus's 8-way
   load probe found nothing), F-T-025-201 (three moderators), F-T-029-2301 (a migration against a request).
3. **Refusals that wait on someone else's private action.** F-T-029-1781, F-T-029-1821.
4. **Tests that pass for the wrong reason.** F-T-019-1681 (a later write hides the state at COMMIT), F-T-029-2302. Astra
   mutates the property, not only the line.
5. **Regressions made by the fix itself.** F-T-029-1901 (a new precheck skips the expiry path), F-T-015-801 (a new early
   return orphans a connected room).
6. **Inventories read in pieces.** F-T-019-2021 (a room is replaced between two listings), F-T-019-2024 (a paging cursor
   misses a room).

### Patterns Opus found first (READ)

7. **Built but unreachable.** F-T-025-1 (no operator can call the suspension function), F-T-015-602 (`refresh()` has no
   caller), F-T-030-1122 (Astra failed the same head but did not report the unwired fence).
8. **Conflict with an earlier decision, or a property that no test covers.** These are the only two Astra PASS / Opus FAIL
   heads: F-T-012-621 (breaks D-012) and F-T-028-1401 (removing the receipt binding leaves the suite green).

Also READ, for Opus: system effects outside the diff, such as F-T-029-1023 (an account lock now held across an RPC-bound
wait) and F-T-030-1641 (advisory keys shared by all test suites). Astra reviewed 1023's head and did not report it.

**Use (INFERRED).** Neither family replaces the other. Ask a reviewer for schedules and mutations (patterns 1 to 6) **and**
for callers, decisions and system effects (7 and 8). A new reviewer such as Neon should do both, and should never treat
"I found nothing under load" as proof that an ordering is safe.

---

## Part B. Decisions that were reversed or caused rework

"What was missed" is READ from the cited entries. The questions are INFERRED.

| Decision | What happened | What was missed at decision time | Ask before deciding |
|---|---|---|---|
| D-026: move npm to pnpm | Reversed by D-101 after 5 fix passes; PR #58 closed | The age floor blocked conversion (D-045, D-048), then every frozen install (D-051); a peer range did not fit (D-052). The new hand-written checks never converged (D-100). | Have we run the real tool end to end in a throwaway copy? What is the stop rule? |
| D-093: a consent update counts as "seen" when sent | Replaced by receipts (D-104, D-106): a new contract slice and a reworked backend | A send can be lost and still be recorded as seen; no liveness check can close that. | What if this message is lost right after we record it? |
| D-126: a client-side ordering rule for consent | Needed a server-side write order (D-136), then a separate locking task (D-140, D-143) | The client cannot know whether a timed-out write will still commit. | Can this party ever know the fact the rule depends on? |
| D-120: one more narrow pass on join-check timing | Failed; code paused for a design page (D-122, D-125) | One timer did two jobs: when to stop waiting, and whether a commit is allowed. | Does each phase have its own deadline and its own late-result rule? |
| D-125 page: 7 s default statement cap | Raised to 12 s (D-141) | Another path may hold the row for about 10 s. | What is the longest legitimate hold of everything this default touches? |
| D-025: a T-016 pass, done with an advisory lock | Reopened as D-037; the operator procedure became "stop the backend first" | An advisory lock disappears with its database session while the sender still runs. | What if the lock holder loses its session but keeps running? |
| D-155 item 3: defer the warm-up race | Withdrawn by D-156 the same day | An existing test failed every time, so it was not a rare race. | Did we run the full suite before calling it rare? |
| D-147: OFF takes SH on live calls | Became KS, with cleanup on NKU (D-200); the fix was then re-split (D-201) | SH waits on a cleanup that holds the call across RPCs, so an OFF could fail and not apply. | Which existing holders conflict with this mode, and do they hold across an RPC? |
| D-150 baseline: calls drop the account lock | A transitional KS was added (D-215) and kept for reports (D-225) | A foreign-key insert still needs the account row while older paths hold it. | In each intermediate slice, who still takes the old lock? |
| D-180 era barrier and D-188 early webhook bind | Combined into a BLOCKER on main (D-196); the fix dropped a closing check (D-198) | Each was correct alone. No rule said what must finish before anything serves. | What starts serving, and what must have committed first? |
| D-054: end reasons for unfriend | The T-027 spec contradicted it; settled in D-075 and D-080 | "Same as a block" was written without checking D-054. | Which existing decisions does this sentence overlap? |
| D-056 and D-057: questions drafted for the human | Withdrawn unasked | The test list was incomplete and the privacy leak was understated. | Has a fresh reviewer checked the facts in the question? |
| D-173: sweep gates | Replaced by D-179, taken off the M1 path (D-188) | The bounds needed latency numbers nobody had measured, and M1 did not need the sweep. | Is this needed now, and do we have the numbers? |

---

## Part C. Implementation: what made implementers loop

**Limits.** Review records do not name the implementer's model, so there is **no per-model rate here**. READ from the log:
most code came from Sonnet seats, but Sol wrote some (for example PR #150), Copilot drafted PR #51, and Opus or the
orchestrator wrote designs and contracts. Of 541 records, 476 map to a PR. The other 65 are mostly rebased heads of the
T-015, T-022 and T-028 stacks, so counts for those PRs are lower bounds.

### Numbers

Distinct heads with at least one FAIL, selected PRs (MEASURED):

| PR | Failing heads | Task shape |
|---|---|---|
| #58 (T-022) | 6 (5 fix passes per D-100) | Hand-written security checks on YAML |
| #9 and #4 | 5 each | Very large first PRs (over 6,000 and 22,000 changed lines) |
| #7, #139, #106 | 4 each | Whole backend; startup lock budget; ordering design |
| #42, #59, #103, #115, #118, #119, #123, #141, #143, #145 | 3 each | Strict parsing, storage recovery, deadlines, locks, text scans |
| #90, #91, #132, #133 | 0 | Contract, storage or pure decision function built on a settled design |

By final PR size (MEASURED on 89 PRs, leaving out 13 with unmapped or rebased heads; docs and tests count as lines):

| Changed lines | PRs | Failed at the first reviewed head | Mean failing heads |
|---|---|---|---|
| up to 250 | 25 | 11 (44%) | 0.56 |
| 251 to 400 | 15 | 12 (80%) | 1.40 |
| 401 to 700 | 20 | 17 (85%) | 1.60 |
| over 700 | 29 | 27 (93%) | 2.28 |

Fix passes add tests, so failing also makes a PR bigger. Size is not proven to be the cause (INFERRED). PR #91 (931 changed
lines) passed both reviews at its only reviewed head, after its design had been accepted (MEASURED).

Of the 324 new or regression gating findings that map to a PR, 221 appeared at the first reviewed head and **103 (32%) at a
later head**; 34 of those 103 are regressions (MEASURED). Expect a fix pass to need a real review.

### Task shapes that loop

1. **Client state with overlapping reads, writes and events.** READ: F-T-023-3, F-T-028-1821, F-T-015-721. Each pass closed
   one schedule and exposed its neighbour (D-124).
2. **Deadlines around locks, commits and cleanup.** READ: F-T-019-1201, F-T-019-1231, F-T-030-1141 (D-122, D-189).
3. **Removing or changing a lock.** READ: F-T-029-504, F-T-029-1023, F-T-029-1641.
4. **Regex or line-based guards.** READ: F-T-022-901, F-T-029-303, F-T-029-1241. For the lock scan we accepted
   the remaining limits three times (D-161, D-170, D-207).
5. **Storage recovery after several failures.** READ: F-T-023-401, F-T-023-601.

### What the fix passes had in common (READ)

- **They fixed the reported schedule, not the rule.** F-T-030-1141 stayed open because the new budget still applied to each
  lock wait separately (D-189).
- **They loosened a test while changing it.** F-T-019-601, F-T-030-941, F-T-029-1601, F-T-015-722, F-T-020-201. The T-029
  briefs already said "do not weaken any test", so the sentence alone is not enough (INFERRED).
- **They widened an error handler.** F-T-030-1471 mapped every cancelled statement to "blocked".
- **They broke tests tied to SQL text.** A scripted mock did not know the new statement on PR #119 (D-164) and again on
  PR #158 (D-216). A waiter filter went vacuous on PR #147 (F-T-029-1121).
- **They kept a reproduction that no longer reproduced.** F-T-029-2221 passed without reaching its pause point.

### Instructions that would have prevented it (INFERRED; copy into briefs)

1. "State the rule this fix enforces, list every path the rule covers, and test each path, not only the reported one."
2. "After three failures in one area, stop coding and write the missing rule." This worked for join-check timing (D-125).
3. "For each assertion you change, show that the old and the new version both fail on the same mutant."
4. "Before changing a SQL statement or lock mode, grep all tests, mocks and scans for its text. Run every file that hits."
5. "Every pause-based test asserts that the pause was reached and has a positive control."
6. "A user refused by their own state gets main's reply before any lock, probe or RPC." The design had this rule. The S3 and
   S4 briefs did not repeat it (MEASURED by grep), and both slices broke it: F-T-029-1781 and F-T-029-1821.
7. "Generation checks cover synchronous callbacks too." The T-015 spec listed late async results, but not a subscriber that
   acts during the notification (F-T-015-503, F-T-015-504).
8. "If a guard needs to understand a language, use its parser or do not build the guard."
9. "One critical area per PR, about 400 lines with tests. Split before review." See D-201 and D-209.

---

## Part E. Design-time rules for Carbon and Neon

### What happened to the most-flagged documents (MEASURED)

| Document | Gating entries across all reviews | Unique gating findings | First reported by Astra / Opus |
|---|---|---|---|
| `lock-coupling-design.md` (PR #115, not on main) | 100 | **30** | 25 / 5 |
| `client-sync.md` (T-018 on main, and PR #106) | 99 | **33** | 26 / 7 |
| `join-check-1g-sweep.md` (PR #128) | 33 | 16 | 12 / 4 |
| `join-check.md` | 36 | 12 | 9 / 3 |

"100 MAJOR findings" is the same 30 findings (6 of them BLOCKER) repeated over review rounds. That is still far too many for
one document. PR #115 and PR #106 never got an Astra PASS. They were accepted as baselines with findings left open (D-150,
D-143), and each later slice had to close some of them.

**Warning (READ).** The baseline lock note is out of date in three places. Read it with D-200 (KS, not SH), D-214 (GET on an
ended call takes no lock) and D-215 (transitional account KS).

### What a design document must state

Each rule is INFERRED from the READ examples in brackets.

1. **The real starting point.** Every existing path that touches the same rows, with its locks, its hold time and any RPC
   made under a lock. Include foreign keys, workers and migrations. [F-T-029-104, F-T-029-110]
2. **One global lock order** covering several rows at the same level, with a deadlock argument for each pair of paths.
   [F-T-029-109, F-T-025-201]
3. **Every intermediate slice.** For each slice, say who uses the old and the new mechanism, and show that exclusion still
   holds between them. [F-T-029-142, F-T-029-161]
4. **A table of phases and deadlines.** When each clock starts, what it bounds in total, and what happens to a result that
   arrives late. `join-check.md` section 10 is the model: both reviewers passed it after two failing heads.
   [F-T-019-2261, F-T-019-1301]
5. **Unknown outcomes.** For each write or call, what happens if the reply is lost, arrives late, or the process restarts.
   Never read "unknown" as "allowed". [F-T-019-2201, F-T-019-1342, F-T-028-1941]
6. **Two-run privacy argument.** For each endpoint, compare idle against a friend's hidden action: status, body, expiry,
   timing, and third-party chains. [F-T-029-101, F-T-028-2044]
7. **Where each decision is made.** Name the single statement that reads all facts, and place refusals from the user's own
   state before any lock. [F-T-029-108, F-T-029-141]
8. **Numbers that add up.** Multiply the budget by the worst case: rooms, waits, connections. State the capacity, not only
   the target. [F-T-019-2205, F-T-019-2245]
9. **Tests that can run as written.** Trace each schedule on today's code: can the pause be reached, is it red on main, and
   does the oracle accept every legal result? Give enumerations a finite bound. [F-T-029-106, F-T-019-1303, F-T-028-1907]
10. **Conflicts with what exists.** List every existing test and `D-NNN` the design changes. Never write "unchanged" without
    checking. [F-T-026-2, F-T-018-14]
11. **Rollout and wiring.** Say who calls it, how an operator reaches it, whether production can start without it, and which
    deployed version reads the new shape. [F-T-025-1, F-T-019-6, F-T-028-401]
12. **One source of truth inside the document.** Tables and prose must agree. A table row that contradicted the prose needed
    its own decision. [D-214]

### Working method (INFERRED)

- Keep a design to one question. Both lock and sync notes mixed several, and new edge cases kept appearing between them.
- Run the risky schedules on real Postgres before review. Both reviewers settled lock questions with SQL replays, not
  argument (D-145, D-149).
- Treat anything a consult adds on its own as new design. Both new MAJORs in round 2 of PR #105 were in one added retry set
  (D-129).
- If round 2 still finds new MAJORs in new places, narrow the scope or change who enforces the rule. D-136 moved ordering to
  the server, and D-188 took the sweep off the critical path.
- Copy the design's rules into each implementation brief. A rule that stays in the note gets missed (Part C, item 6).
