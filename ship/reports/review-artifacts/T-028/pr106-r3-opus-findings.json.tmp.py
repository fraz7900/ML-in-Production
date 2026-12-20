import json
D = "projects/yaarian/apps/mobile/docs/client-sync.md"
S = "projects/yaarian/apps/mobile/docs/consent_schedule_count.py"
R = "ship/reports/review-artifacts/T-028/pr106-r3-opus-repro.py"
def f(id, sev, cls, status, file, line, title, evidence, test):
    return dict(id=id, severity=sev, **{"class": cls}, status=status, file=file, line=line,
                title="PR #106 — " + title, evidence=evidence, test=test, decision=None)
findings = [
 f("F-T-028-1905", "MAJOR", "new", "fixed", D, 325,
   "A delayed older write can no longer commit after a newer one from the same writer",
   "11.1 step 2 refuses any writeSeq <= the writer's high inside the locked transaction, so safety no longer needs a time window. "
   "Replayed Astra (OFF start, W1 ON lost before service, W2 OFF confirmed, G1 agrees, W1 served at +2 s) and Opus O1/O2 "
   "(including detached, W1 at 5 s, attach at 40 s): W1 has seq 1 <= high 2 and is refused with 409 and no effect; the server stays OFF "
   "and the final resync confirms OFF. R10 keeps the exact tuple and never infers success from a read.",
   S + " regression_cases '1905' (server model) and manual replay of pr106-r2-opus-r10.py O1/O2 against 11.1"),
 f("F-T-028-1941", "BLOCKER", "new", "fixed", D, 325,
   "A timed-out OFF can no longer commit after the newer ON from the same session",
   "Mutual; W1 OFF (seq 1) times out before service; W2 ON (seq 2) commits and is confirmed; G1 snapshots mutual; W1 is served late: "
   "1 <= high 2, refused. G1 confirming mutual is now correct (server holds ON). Same with the echo dropped. "
   "R6 also keeps checking/ownPending while the retry exists. The cross-installation variant of this shape is F-T-028-1981.",
   S + " regression_cases '1941'; manual replay of pr106-r2-astra-replay.py (1941)"),
 f("F-T-028-1942", "MAJOR", "new", "fixed", D, 328,
   "The automatic re-send can no longer undo a later turn-off from another session",
   "A ON committed (A seq 1), reply and echo lost; B OFF commits (last_off[B] set); A recovers with the exact tuple: seq 1 <= high[A] 1, "
   "refused (duplicate). If A's ON was never served, base 0 < last_off[B] fences it (commit high only, 409). R10 no longer re-sends on a "
   "disagreeing read. Holds for distinct sessions; M1 has only one session per account, see F-T-028-1981 for the shared-session case.",
   S + " regression_cases '1942/1961'"),
 f("F-T-028-1943", "MAJOR", "new", "fixed", D, 400,
   "A never-served OFF is retried while detached until definitive",
   "No 30 s window remains. R10 retries the exact tuple (1 s doubling to 30 s) until a definitive answer, R11 lets pending writes and "
   "retries start while detached, R14 journals the tuple across restart. Lose OFF before service, detach, attach at +31 s: the retry has "
   "already committed OFF (or commits now); a read saying ON never retires it.",
   "manual replay of pr106-r2-astra-replay.py (1943) against R10/R11; the script's own '1943' case is a tautology (F-T-028-1983)"),
 f("F-T-028-1961", "BLOCKER", "new", "fixed", D, 328,
   "Re-enable without user action after another session's turn-off is fenced",
   "O3: A ON committed, connection lost; B OFF commits, echo to A dropped; A reconnects. R10 no longer re-sends on disagreement; the exact "
   "retry (A seq 1) is refused as a duplicate. Mirror O4 (A OFF committed, B ON with base >= A's OFF): A's retry refused, B's enable stands; "
   "if A's OFF was never served it commits after B's ON (OFF wins, fail closed; scope question in F-T-028-1982).",
   S + " regression_cases '1942/1961'; manual replay of pr106-r2-opus-r10.py O3/O4"),
 f("F-T-028-1963", "MINOR", "new", "fixed", D, 332,
   "Safety no longer depends on a server time bound; a request deadline is added for liveness",
   "11.1 step 4 states that pre-ingress delay and an uncertain COMMIT remain unbounded and that safety rests on step 2, which is correct. "
   "It adds a 2 s ingress deadline (pool wait capped, statement_timeout/lock_timeout per query, recheck before mutation and COMMIT) and a 10 s "
   "client timeout. Feasible: pg Pool has no per-call connect timeout (needs a race plus release of a late client) and the auth query runs on "
   "the pool outside a transaction, so SET LOCAL cannot cover it (needs a transaction or query_timeout); see F-T-028-1984 for slicing.",
   "services/backend/src/app.ts:44, consent/routes.ts:152-191, auth/routes.ts:27-38"),
 f("F-T-028-1944", "MAJOR", "new", "fixed", D, 437,
   "Seed phase A now ends at trace length plus d and hands the rest to the drain",
   "11.4 branches 'for exactly trace length + d choices or until idle' and 'End of budget always transfers outstanding work to phase B'. "
   "Seed a: 13 + 2 = 15; the remaining W3, P2-P4 and echoes drain in phase B. Zero-cost traces are asserted to reach their last step. "
   "Script prints a 15 and the 15 phase-A maxima match the page.",
   "python3 -I " + S + " (exit 0)"),
 f("F-T-028-1945", "MAJOR", "new", "fixed", D, 446,
   "The reliable drain attaches detached sessions before the final resync",
   "Phase B: 'While detached first check R11 and settle pending writes, then attach each detached live session once and verify one read if "
   "owed', then serial resyncs. Seed i: W2 and its POST settle detached, attach issues the owed read, D clears by R3, R13 holds.",
   "manual replay of pr106-r2-astra-replay.py (1945); the script's '1945' case is a tautology (F-T-028-1983)"),
 f("F-T-028-1962", "MAJOR", "new", "fixed", D, 437,
   "The 16-choice cap that seed a could not meet is replaced by a per-seed bound",
   "Same fix as 1944: the cap is length + d per seed (a: 15) with phase B draining. My round-2 count (pr106-r2-opus-budget.md: 22 choices "
   "needed) no longer fails because the 9 remaining choices run in phase B.",
   "python3 -I " + S),
 f("F-T-028-1964", "MINOR", "new", "fixed", S, 12,
   "Script rule numbers and seed h corrected",
   "Docstring now cites 11.4 and R3/R4; h2 starts off, queues OFF, loses W1 before service, serves it late; timeouts are only POST choices.",
   "read " + S + " lines 1-16 and client-sync.md:474"),
 f("F-T-028-1965", "MINOR", "new", "fixed", D, 496,
   "ownPending is added in #95 and failing probes are committed per slice",
   "11.5 item 2 (#95) exposes ownPending; probes are committed first in the affected slice; replay, S1 and seed groups are separate PRs.",
   "read client-sync.md:487-507"),
 f("F-T-028-1981", "MAJOR", "new", "open", D, 325,
   "A client-allocated sequence per session refuses later turn-offs when the session runs on two installations or its journal is lost",
   "11.1 keys the fence by authenticated session, while R7/R14 allocate writeSeq from a per-installation journal and a 409 is never rebased. "
   "In M1 an account has exactly one session, created at registration with no login or refresh (services/backend/src/auth/routes.ts:41-60), "
   "so a second device only exists as the SAME session token on two installations (mobile sessionStore.ts uses SecureStore defaults, not "
   "*_THIS_DEVICE_ONLY, so an iOS backup restore copies the token and any journal kept there). Ordering (a): old and new phone share the token and "
   "journal reservation [100,..); the old phone toggles to seq 141 and ends ON; on the new phone each turn-off (seq 101, 102, ...) gets 409, the "
   "verify read shows ON, the user's reversal is lost 41 times in a row before one commits. Reverse order lets an older OFF (higher seq) commit "
   "after a newer ON. (b) The journal is lost or unreadable while the session key survives (R14 only says 'restore on same-session restart' and "
   "'report on storage failure'): seq restarts at 1 <= high and the next turn-off is refused, consent stays ON. (c) After a database restore, "
   "known > ownVersion (known never lowers), so every write is refused by 'base > ownVersion' and R5 marks doubt on every idle publish forever. "
   "Breaks D-111 ('no user reversal lost') and R7/R13 of the page. Fix direction: key the writer by a per-installation id regenerated whenever its "
   "journal is missing (so a cloned or reset install is a new writer under the cross-writer rule), never refuse an OFF on base, and return the "
   "writer's own high/ownVersion (own data only) so a refused newest tap can be re-minted.",
   "python3 -I " + R + " (exit 1: 1981a, 1981b, 1981c)"),
 f("F-T-028-1982", "MINOR", "new", "open", D, 306,
   "Cross-session OFF-wins goes beyond D-130 (3): an OFF that was never observed can undo a confirmed enable with no time bound",
   "D-130 (3) accepted 'an enable may be lost when another session of the same user turned consent off and its echo has not arrived'. "
   "11.1 makes OFF win in any service order, and R10 (retry until definitive), R11 (no expiry while detached) and R14 (journal across restart) "
   "keep an unobserved OFF retryable indefinitely. Ordering: session A taps OFF, its PUT is lost before service and A goes offline; B enables, "
   "it commits, B confirms it, the friend gets the mutual event and push; 48 h later A reconnects and its exact retry commits OFF. The enable was "
   "not 'lost' but applied and revoked two days later without a user action at that time. Fail-closed and silent, so no privacy rule breaks, and "
   "unreachable in M1 (one session per account, see 1981), so not gating; it needs a recorded human decision (extend D-130 (3) explicitly, or "
   "bound how long an unobserved OFF may stay retryable) before multi-session login ships. The page's claim that this 'needs D-130 (3) only' "
   "should cite that decision.",
   "python3 -I " + R + " (exit 1: 1982)"),
 f("F-T-028-1983", "MINOR", "new", "open", S, 135,
   "The script's 1943, 1944/1962 and 1945 'reproductions' are tautologies",
   "c2f8c9f added hand-written stubs of the old behaviour (run returns mine when detached, phase_end returns length + pending, drain_attached "
   "returns its argument) and d5cbce0 replaced the stubs: phase_end(13, 2) == 15 and drain(False, True) == (True, False, 1) hold by construction "
   "and exercise no rule. Only the run() server model is substantive. Fine as sizing notes, but they must not be cited as failing-first "
   "probes (review-protocol 4.2); the explorer PRs carry the real ones.",
   "read " + S + " lines 125-176"),
 f("F-T-028-1984", "MINOR", "new", "open", D, 493,
   "Deadline slice spans two critical areas; the response pad's scope is unstated",
   "11.5 item 1 puts 'deadline handling' (which must 'cover auth queries too') in one slice: that touches services/backend/src/auth/** and "
   "consent/** (two critical areas; review-protocol 1 allows one per PR) plus app.ts pool handling. R12 'Release consent responses at ingress + "
   "2 s' does not say whether GET and confirm are padded; if they are, each R3 repeat costs at least 4 s and every toggle shows pending for 2 s. "
   "No friend-dependent branch exists on the OFF path today (routes.ts:163-189), so the pad is defence in depth; state its scope and measure it.",
   "read client-sync.md:332-338, 402-407, 492-495"),
]
summary = ("Opus second review, full review of the D-136 design element at d5cbce0 (delta from ba558b7 read in full, plus 11.1-11.5). "
 "The server write fence (per-writer writeSeq high and other-writer last_off versus base, under the existing account locks) closes all "
 "unknown-outcome orderings from round 2 for one installation per session and for distinct sessions: 1905, 1941, 1942, 1943, 1961 fixed; "
 "1963 closed because safety no longer relies on a time bound. Explorer budget 1944, 1945, 1962 fixed; counts reproduced (426 S1 schedules, "
 "max 13, 15 seed prefixes, 372 deviation sets, exit 0). Privacy holds: ownVersion is the recipient's own counter, unaffected by the friend; "
 "the new 409s concern only the user's own writers; OFF stays silent. Contract fields are minimal and strict (Zod strictObject extend, z.int "
 "safe range; add strict-parse tests). New MAJOR F-T-028-1981: in M1 an account has exactly one session, so a second device is the same "
 "session on two installations (iOS keychain restore) or a lost journal, and the per-installation sequence then makes the user's later "
 "turn-offs be refused (41 times in the model) or lets an older OFF commit after a newer ON; a database restore refuses every write. "
 "MINOR: 1982 the cross-session OFF-wins rule goes beyond D-130 (3) with no time bound (needs a human decision before multi-session login, "
 "not reachable in M1); 1983 tautological script cases; 1984 deadline slice spans auth and consent, response pad scope. Slice plan is "
 "otherwise realistic. Reproductions: ship/reports/review-artifacts/T-028/pr106-r3-opus-repro.py. Gate: FAIL (1981 open MAJOR, new).")
json.dump({"summary": summary, "findings": findings},
          open("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-028/pr106-r3-opus-findings.json", "w"), indent=1)
