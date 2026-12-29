// mk-result.mjs: writes result.json. VERDICTS are set here by hand once every run is in.
import { writeFileSync } from "node:fs";

const E = "projects/yaarian/services/backend/src/safety/erase/";
const A = "data/t052-s7r2-o/";
const PENDING = process.argv[2] ?? "INCONCLUSIVE";
const fixed = (id, severity, file, line, title, evidence, test) =>
  ({ id: `F-T-052-${id}`, severity, class: "new", status: "fixed", file: E + file, line, title, evidence: `[ordinary mistake] ${evidence}`, test, decision: null });
const open = (id, file, line, title, evidence, test) =>
  ({ id: `F-T-052-${id}`, severity: "MINOR", class: "new", status: "open", file: E + file, line, title, evidence, test, decision: null });

const slices = [
  { slice: "S7a", head: "0fbaadda55986f7ffafed059742d2fb3b4064bc9", base: "30e92209deaf946618467f1f2de5459d41da76e3", verdict: PENDING,
    summary: "All round 1 findings of the model are repaired; each fault turns red with its own assertion. Two MINOR notes.",
    findings: [
      fixed(2101, "MAJOR", "test-s7-model.ts", 311, "The watcher skips commits made through SELECT", "a write outside a transaction is seen: fault a-hidden is red ('forbidden: accounts.receive_calls').", "m2.log a-hidden@model; watcher.json"),
      fixed(2102, "MAJOR", "test-s7-model.ts", 130, "A valid profile erasure fails the used rule", "correct job green; usedNoProfile, usedLowered, usedNoAccepted, usedSenderOnly, usedAlways and o5 red with 'used was not raised'.", "c1.log, m5.log"),
      fixed(2103, "MAJOR", "test-s7-model.ts", 159, "The model gives the small clean an extra day", "a-hash and a-expiry red; hash and code one hour early and one hour late red.", "m2.log, m3.log, m4.log"),
      fixed(2104, "MAJOR", "test-s7-model.ts", 153, "The opener and chat stamp can be committed separately", "a-split red ('forbidden: friendships.opener_asked_by').", "m2.log a-split@model"),
      fixed(2112, "MINOR", "test-s7-model.ts", 7, "Clock exceptions extend beyond the two named tables", "the header names all three, by reading.", null),
      fixed(2080, "MAJOR", "test-s7-model.ts", 130, "The model forbids the profile step to raise `used`", "same as 2102; o5 red by the model itself ('used was not raised').", "c1.log o5@cases"),
      fixed(2083, "MINOR", "test-s7-model.ts", 226, "False red when a round falls exactly on the hour", "the story on the hour is green on the correct job; profile, request, consent, call, hash and code one hour early red.", "c1.log, m3.log, m4.log"),
      fixed(2087, "MINOR", "test-s7-model.ts", 7, "The header's list of times that do not move is not complete", "same as 2112.", null),
      open(2144, "test-s7-model.ts", 10, "The header names the wrong older test for two of the four states",
        "[ordinary mistake] fault o8 (a held request is never erased) turns no loop-all test red but seven of friend-request-end.test.ts; fault o13 (clock instead of line) turns no line.test.ts test red but call-step, consent-step, chat-step, f7-clock and others. Proposal: name friend-request-end and f7-clock/call-step.", A + "old1.log"),
      open(2145, "test-s7-model.ts", 329, "The watcher does not see a commit written as END or behind a comment",
        "[ordinary mistake] watcher.json: 'begin-end' and 'comment before commit' show no look at all, a DO block with inner commits only one afterwards. The job writes plain COMMIT, and a lasting change is still found at the end of the round ('a change that no commit showed'); only a write undone in between would be missed. Proposal: strip comments first and accept END.", A + "gaps.test.ts case W"),
    ] },
  { slice: "S7b", head: "0e13d8ee4a3d5d794fb856388f426d85b1343df4", base: "0fbaadda55986f7ffafed059742d2fb3b4064bc9", verdict: PENDING,
    summary: "The world compares after each attempt, has participants, and every call ends as meant. Two MINOR notes.",
    findings: [
      fixed(2105, "MAJOR", "test-s7-world.ts", 336, "A second route can undo a forbidden write before it is checked", "a-temporary red, naming the route (PUT v1 call-consent).", "m2.log a-temporary@model"),
      fixed(2106, "MAJOR", "test-s7-world.ts", 257, "The stuck call has no participant mappings to protect", "a-room red ('gone too early or must stay: call_participants').", "m3.log a-room@model"),
      fixed(2107, "MAJOR", "test-s7-world.ts", 267, "The cancellation case can disappear while all call checks pass", "a-endings red ('the call did not end as meant: cancel').", "m3.log a-endings@model"),
      open(2146, "test-s7-world.ts", 320, "The v3 confirm route never gets a real receipt after the end",
        "[ordinary mistake] with the pair check taken out of v3 confirm the probe sees nothing written with its made-up receipt; the model file is red only because that fault answers 500 once the chat is gone. With a fresh real receipt (my case R3) the write is seen. Held elsewhere: f7-story case 8 and consent-step ('changed pair data'). Proposal: hand probe a v3 receipt too.", A + "gaps.test.ts R3, m1.log and con1.log v3confirm"),
      open(2147, "test-s7-world.ts", 381, "A failing clean-up hides the error that stopped the run",
        "[ordinary mistake] on an overloaded machine seed 777 ended with 'Connection terminated due to connection timeout' from DROP SCHEMA in close(); the first error was replaced by it and two v3 requests of the probe were reported as unhandled 503. The run was red, never falsely green. Proposal: keep the first error and throw it, and settle the started v3 requests before leaving probe.", A + "s1.log"),
    ] },
  { slice: "S7c", head: "1213978d15319d744b4c55dfb2d2233692ca78df", base: "0e13d8ee4a3d5d794fb856388f426d85b1343df4", verdict: PENDING,
    summary: "The clock case keeps its people, go-on is watched and every write route is sent before and after.",
    findings: [
      fixed(2100, "MAJOR", "s7-model.test.ts", 4, "Random deletions can invalidate both pairs reserved for the clock test", "seed 18004 green, and seeds of my own.", "s1.log, s2.log"),
      fixed(2108, "MAJOR", "s7-model.test.ts", 159, "go-on bypasses every-commit protection", "a-go red ('more than the line changed'), a-evidence red, goFar red.", "m2.log, m3.log, m4.log"),
      fixed(2111, "MAJOR", "s7-model.test.ts", 219, "The only post-erasure write probe skips both call routes", "`sent` is filled at each request; every route of TRIED is asserted before and after. Practice routes carry a made-up id (practice is off, known).", "by reading, base-tests.log"),
      fixed(2081, "MAJOR", "s7-cases.test.ts", 24, "No bar ever stands while it matters", "repaired in S7e: o1, o2, o3, o6 and o18 red.", "c1.log"),
      fixed(2082, "MAJOR", "s7-cases.test.ts", 36, "Content that the design promises to empty is never there", "repaired here and in S7e: o20 red; o10 and o21 red as erase_failed, because the database check of migration 044 refuses them first.", "c1.log, why.txt"),
      { ...open(2084, "s7-model.test.ts", 1, "Four more states are never reached or not told apart", "[ordinary mistake] left on purpose. o7, o8 and o13 stay green here; o7, o8, o11, o12 and o13 are each held by older tests. For the names in the header see 2144.", A + "m5.log, old1.log") },
      fixed(2088, "MINOR", "s7-model.test.ts", 83, "Wrong comment, and after a block only the blocker tries the routes", "both sides probe now.", "by reading"),
      fixed(2089, "MINOR", "s7-model.test.ts", 3, "One seed by default; the pull request text says seeds 1 and 2", "the header says what the code does; I did not open the pull request text.", null),
      fixed(2090, "MINOR", "s7-cases.test.ts", 84, "A held room that settles late is never followed to the end", "repaired in S7e: o4 and o19 red.", "c1.log"),
      { ...fixed(2091, "MINOR", "s7-cases.test.ts", 24, "No test holds 'a suspension alone does not erase the profile'", "repaired in S7e: o18 red ('forbidden: accounts.profile_erased_at').", "c1.log"), class: "out-of-diff" },
    ] },
  { slice: "S7d", head: "511b043060264f9963b88902b8fa76ecfbfa825c", base: "1213978d15319d744b4c55dfb2d2233692ca78df", verdict: PENDING,
    summary: "Ids one to one, headers compared, a look at hour 47. One MINOR: times are compared in whole hours.",
    findings: [
      fixed(2109, "MAJOR", "s7-worlds.test.ts", 42, "Normalization erases a visible distinction between accepted request ids", "a-ids red (6 answers differ).", "w1.log"),
      fixed(2110, "MINOR", "s7-worlds.test.ts", 230, "The talk creation probe compares validation errors", "an answer 'invalid_request' is now red at both places, by reading; green on the correct product.", "base-tests.log"),
      fixed(2085, "MINOR", "s7-worlds.test.ts", 235, "A report window that differs is not seen", "o14 red on exactly the report at hour 47 (204 against 404).", "w1.log"),
      fixed(2086, "MINOR", "s7-worlds.test.ts", 130, "Answer headers are not compared", "o15 red (70 answers differ).", "w1.log"),
      open(2143, "s7-worlds.test.ts", 53, "Times are compared in whole hours, so a small difference that gives a deletion away is not seen",
        "[ordinary mistake] fault twentyMinutes (expiresAt of a request moves by 20 minutes when the other person deleted) stays green; L can read that time, so L could tell a deletion from a block. The product is right today. Not checked whether an older test holds it. Proposal: give every time that was stored before the end a name by its first value, as ids get one.", A + "w2.log twentyMinutes@worlds"),
    ] },
  { slice: "S7e", head: "d9279da8fa50a9095dad4c6a2c1f0435376695c2", base: "511b043060264f9963b88902b8fa76ecfbfa825c", verdict: PENDING,
    summary: "The four stories assert the state first and hold their faults. Three MINOR states are missing; older tests hold the two that change behaviour.",
    findings: [
      open(2140, "s7-cases.test.ts", 36, "Nobody deletes while suspended and is lifted days later",
        "[ordinary mistake] design 5 counts from the earlier of asked_at and closed_at. Fault laterClosed (closed_at alone) stays green in all three S7 files; such an account would be finished days after day 30. Held elsewhere by one test: profile-step.test.ts 'uses the earlier end (2, 673 hours ago)'. My case R1 is red with it ('erase_late') and green on the correct job. Proposal: take R1 over.", A + "gaps.test.ts R1; c1, m1, w3, old1.log"),
      open(2141, "s7-cases.test.ts", 60, "No chat ends twice at different hours",
        "[ordinary mistake] design 2 takes the earliest end. Fault latestEnd (GREATEST for LEAST) stays green in all three S7 files; a deletion after a block would keep the chat longer. Held elsewhere: ended, chat-step and f7-clock tests. My case R2 is red with it ('not emptied by hour 72') and green on the correct job. Proposal: take R2 over.", A + "gaps.test.ts R2; c1, m1, w3, old1.log"),
      open(2142, "s7-cases.test.ts", 36, "No closed account without a profile that only declined",
        "[ordinary mistake] fault usedClosedDeclined stays green in the stories and the model file; my case R4 is red with it. By reading, no behaviour changes, because the mark 'answered' of a closed account is not used. Not checked against older tests.", A + "gaps.test.ts R4; c1.log, m1.log"),
    ] },
];
writeFileSync(new URL("./result.json", import.meta.url), JSON.stringify({ slices }, null, 1) + "\n");
console.log(slices.map((s) => `${s.slice} ${s.verdict} fixed ${s.findings.filter((f) => f.status === "fixed").length} open ${s.findings.filter((f) => f.status === "open").length}`).join("\n"));
