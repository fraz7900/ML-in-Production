"""Writes the result file of the S6b1 review."""
import json

B = "projects/yaarian/services/backend/"
OUT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/data/t041-s6b1-opus-r1.json"
HERE = "data/t041-s6b1-opus-r1/"


def item(number, status, file, line, title, evidence, test, cls="new"):
    return {"id": f"F-T-041-{number}", "severity": "MINOR", "class": cls, "status": status, "file": B + file,
            "line": line, "title": title, "evidence": evidence, "test": test, "decision": None}


OM, MC = "[ordinary mistake] ", "[missing context] "
findings = [
    item(2021, "open", "src/talk/end.test.ts", 71,
         "The sweep tests know only calls that the person started, and only practice calls",
         OM + "The helper inCall always makes the person the caller of a practice call. In reality the person asked is the "
         "callee, and a friend call closes requests too. Two faults leave all 29 tests of end.test.ts green: `who = c.caller` "
         "instead of `IN (c.caller, c.callee)`, and `c.kind = 'practice'` added in end.ts inCall. With either, requests stay "
         "open during a call. The code itself is right: my 68 combinations with real rows (held or shown, whose call, role, "
         "kind of call, before or after the asking, time over or not) all gave the status of design section 10; both faults "
         "fail there.",
         f"{HERE}combos.probe.test.ts; faults callee-forgotten and practice-calls-only (logs a@..., c@...). Fix: give inCall "
         "a role and a kind, and add a callee row and a friend-call row to the table of the test at line 245."),
    item(2022, "open", "src/talk/end.test.ts", 91,
         "The `not now` against no answer test wipes out the times, although its comment says the length stays",
         OM + "`bare` replaces every time by the word time, so a declined request that reads with another length than an "
         "expired one passes; that would tell the asker that the person said no. Fault: expiresAt 5 s shorter when the stored "
         "status is declined: end.test.ts and reads.test.ts, 62 tests, all green. This is F-T-041-2003 again; reads.test.ts "
         "now does it rightly. The code is right.",
         "Fault declined-looks-shorter, logs/a@declined-looks-shorter.log. Fix: put expiresAt minus createdAt in the place "
         "of the times, as in reads.test.ts."),
    item(2023, "open", "src/talk/end.test.ts", 175,
         "Only a deleted session is tested while an action waits, not a suspended account or a sign-in that ran out",
         OM + "AT_SQL also asks for `a.status = 'active'` and `s.expires_at > t.now`. Without either one all 29 tests stay "
         "green, and an account suspended during the wait could still end a request. The code is right: in my probe both "
         "answer 401 and the request stays pending.",
         f"{HERE}combos.probe.test.ts (third test); faults suspended-may-act and run-out-session-may-act survive end.test.ts "
         "and fail in the probe. Fix: it.each over the three ways of losing the sign-in."),
    item(2024, "open", "src/talk/end.ts", 40,
         "Nothing notices an action that takes no pair keys, or only its own key",
         OM + "Design section 9 wants the account keys and the pair key, shared, before the row. Without lockPairKeys, or with "
         "[me] in place of the two, all 29 tests stay green, and the lock scan (s0Violations over the production files with "
         "the changed end.ts) reports nothing, also not for the keys taken after the row. I found no wrong end through it: "
         "76 mixed rounds without the keys had no 5xx and no double end, because the row lock still puts them in order. The "
         "code is right: an action beside a block waits at the advisory key, then answers 409.",
         f"{HERE}races.probe.test.ts (first test) and scan.probe.test.ts; faults no-keys and keys-of-one. Fix: one test that "
         "parks a decline behind a held pair key and expects the lock type advisory."),
    item(2025, "open", "src/talk/end.test.ts", 98,
         "No test sees an event that goes out before the commit, nor the sweep on the pool of the requests",
         OM + "Told at once instead of through deliver, for an action and for the sweep: all 29 tests green; the create has "
         "such a test in routes.test.ts (line 282), the ends have none. With sweepTalkRequests(services) in place of "
         "maintenanceServices in app.ts, end.test.ts and ring-sweep.test.ts stay green (35 tests); the sweep would then "
         "compete with the requests for connections. The code is right in all three.",
         "Faults end-told-early, sweep-told-early, sweep-on-other-pool. Fix: hold the end with the existing trigger "
         "(key 777), or make its COMMIT fail, and expect no event; and one look at which pool the timer uses."),
    item(2026, "open", "src/talk/end.test.ts", 384,
         "The two timer tests can fail on right code: the server must start within 10 s, beside other suites that migrate",
         OM + "In my first run on unchanged code `ends requests while the ring sweep fails` failed with "
         "AVV_ERR_PLUGIN_EXEC_TIMEOUT; seven later runs passed. A likely cause, not proven for that run: buildApp with "
         "maintenance runs migrate(), which takes the advisory key 786195022 once for each file, one key for the whole "
         "database and so shared by all suites. Measured start: 0.14 s alone, 5.7 s beside three suites being set up in the "
         "same test run, and a timeout when the key is held for 11 s. CI runs four suites at once. ring-sweep.test.ts "
         "starts its servers the same way, from before this slice. The other time bounds held: three runs of "
         "routes.test.ts (2.9 s bound) and six of the creates that must be let go within 2 s, five files at once; the "
         "creates have the least room, since a wait of 0.3 s and all steps between must fit in the 2 s.",
         f"{HERE}startup.probe.test.ts; logs r1 to r10. Fix: start the server of the timer tests once before the tests with "
         "a longer limit for its start, or try the start again on that error."),
    item(2027, "open", "src/talk/end.ts", 75,
         "One row that the contract refuses stops the sweep for everybody",
         OM + "talkUpdated calls TalkRequest.parse inside the transaction. One pending row that it refuses throws a ZodError, "
         "the whole pass is rolled back, and the next one meets the same row: no request is ended by the sweep any more, only "
         "talk_sweep_failed once a minute. With one row of kind `open` (allowed by migration 026, refused by the contract) "
         "another run-out request stayed pending. Nobody writes such a row today; it becomes possible when `open` comes, or "
         "when a prompt or language is taken out of the contract while a request is open.",
         f"{HERE}combos.probe.test.ts (poison row). Fix, at the latest with kind `open`: build the event for each row in its "
         "own try, log it, and keep the end."),
    item(2028, "open", "src/talk/end.ts", 62,
         "The cost of a sweep grows with open requests times running calls",
         MC + "Old rows cost nothing: 100 000 ended requests, 1.3 to 1.9 ms a pass (9 ms the first). But inCall asks "
         "`who IN (c.caller, c.callee)`, so running calls are gone through again for each open request: with 1000 running "
         "calls 100 open requests take about 100 ms and 1000 take 300 to 690 ms, each second, on one maintenance connection. "
         "2900 run-out requests were cleared in 29 passes. Far above the size of Milestone 1, so nothing to do now.",
         f"{HERE}cost.probe.test.ts, logs/cost.log. When it matters: read the people of accepted calls once, in a CTE, and "
         "compare with that."),
]

earlier = [
    (2001, "src/talk/reads.test.ts", 98, "No test reads somebody else's request that was shown, accepted or ended",
     "Fault single-any-unheld now fails 10 tests.", "new"),
    (2002, "src/talk/reads.test.ts", 164, "Nothing holds 'no write, no lock' for the reads",
     "The three reads now run read-only; fault list-lock (FOR SHARE) fails that test.", "new"),
    (2003, "src/talk/reads.test.ts", 92, "The twin test wipes out the times, so a held request with another length passes",
     "The length is now compared; fault view-held-shorter fails 7 tests. The same slip is new in end.test.ts: F-T-041-2022.",
     "new"),
    (2004, "src/talk/reads.ts", 16, "The list has no upper bound of its own",
     "LIST_LIMIT with the accepted one first, then the newest, shown oldest first; fault list-oldest-kept fails.", "new"),
    (2005, "src/talk/reads.test.ts", 177, "No test for a badly formed id, nor that the sign-in comes before it",
     "Fault single-id-first fails the new test.", "new"),
    (2006, "src/talk/facts.ts", 80, "No test keeps the switch of the other kind (`open`) apart from the one for practice",
     "Fault own-switch-kind fails the test of the own state.", "pre-existing"),
    (1961, "src/t041-s5h-block-answer.test.ts", 120,
     "No test fails when a block that is refused at the COMMIT itself is answered 204",
     "Three tests at the COMMIT; fault stored-before-commit fails all three.", "new"),
    (1962, "src/logging.ts", 19, "Two sentences point at the wrong thing after the change",
     "By reading: both sentences now name the right thing.", "new"),
    (1963, "README.md", 102, "A room that stays open after a block now leaves no log line until room_cleanup_stuck",
     "By reading: the README now says so in its own sentence.", "new"),
    (1981, "src/talk/routes.test.ts", 416,
     "Two faults leave all route tests green: places for each person asked, and a new 2 s once the place is got",
     "Faults places-per-asked and time-from-the-place each fail their new test.", "new"),
    (1982, "src/talk/routes.test.ts", 394, "Test 7c can fail on right code: three requests must take less than 500 ms",
     "The 500 ms bound is gone; three runs beside four other files passed.", "new"),
    (1985, "src/lock-sites.ts", 77, "A key taken behind the talk keys by an SQL constant of the same file is not reported",
     "By reading, and the scan's own tests with the new case pass (445 tests of lock-sites*).", "new"),
    (1987, "src/talk/routes.test.ts", 282, "An event of one test can arrive in the next one, which expects none",
     "By reading: events are compared by the test's own people; three runs passed.", "new"),
]
findings += [item(n, "fixed", file, line, title,
                  (MC if n == 2004 else OM) + why, "Faults and logs in " + HERE, cls)
             for n, file, line, title, why, cls in earlier]

summary = (
    "PASS. T-041 S6b1, 2b8dc956..b4c1f5dc: no BLOCKER, no MAJOR, 8 new MINOR findings (F-T-041-2021 to 2028), and all 13 "
    "earlier points are fixed. The code agrees with the design in everything I tried: 68 combinations for the sweep, 76 "
    "mixed rounds (both actions, sweeps, creates, sign-out, block) with one end, each person told once and no 5xx. An "
    "action or an event does not tell the person asked about a held request: same 404, same time (median 1.20 against "
    "1.25 ms, and 0.93 to 0.95 against 0.93 to 0.94 in four more runs). When a request closes tells held from shown only "
    "through a call that began before the asking, which the design accepts. Of 31 faults of my own the tests notice 21; the "
    "10 others are in 2021 to 2025. One run on unchanged code failed on the start time of a server (2026). The changed "
    "ring-sweep test is right, and a lasting fault is still seen: a named line each minute. The merges hide nothing.")
with open(OUT, "w", encoding="utf-8") as file:
    json.dump({"summary": summary, "findings": findings}, file, indent=2, ensure_ascii=False)
    file.write("\n")
print(len(findings), sorted({f["status"] for f in findings}))
