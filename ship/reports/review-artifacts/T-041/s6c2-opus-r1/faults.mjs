// Own faults of this review. `measure-*` do not change the server: they print what the tests themselves do.
const ACC = ["src/talk/accept.test.ts"], BES = ["src/talk/accept-beside.test.ts"];
const A = "talk/accept.ts", P = "calls/practice-start.ts", R = "auth/replace.ts", B = "talk/accept-beside.test.ts";
const one = (tests, file, from, to) => ({ tests, edits: [[file, from, to]] });
const SIGNED = "  if (!await stillSignedIn(db, session.accountId, session.tokenHash)) throw new HttpError(401, \"unauthorized\");\n";
const WAITS = [
  [B, "expect(last.replies).toEqual([204, \"409 conflict\"]);", "expect(last).toEqual({ waits: [\"advisory\"], replies: [204, \"409 conflict\"] });"],
  [B, "expect(last.replies).toEqual([201, \"409 conflict\"]);\n      expect([await statusOf(cd)", "expect(last).toEqual({ waits: [\"advisory\"], replies: [201, \"409 conflict\"] });\n      expect([await statusOf(cd)"],
];

export const FAULTS = {
  "measure-orders": { tests: BES, edits: [
    [B, "    await key.release();\n    return { waits,", "    console.log(\"MEASURE behind\", expect.getState().currentTestName, Math.round(performance.now() - started));\n    await key.release();\n    return { waits,"],
    [B, "    const one = await park(name, first);", "    const started = performance.now();\n    const one = await park(name, first);"],
    [B, "    const key = await holdKey();\n    const saying = await park(\"slow_yes\", yes(b!, ab));",
      "    const born = performance.now();\n    const key = await holdKey();\n    const saying = await park(\"slow_yes\", yes(b!, ab));\n    console.log(\"MEASURE 59 s request parked after\", Math.round(performance.now() - born));"],
    [B, "    await key.release();\n    expect(await answered(saying.promise)).toBe(200);\n    expect(await Promise.all(",
      "    console.log(\"MEASURE three closings\", Math.round(performance.now() - parked));\n    await key.release();\n    expect(await answered(saying.promise)).toBe(200);\n    expect(await Promise.all("],
    [B, "    const first = await park(\"one\", closes[0]!);", "    const parked = performance.now();\n    const first = await park(\"one\", closes[0]!);"],
    [B, "      expect(done.filter((reply) =>", "      console.log(\"MEASURE round\", by, JSON.stringify(done));\n      expect(done.filter((reply) =>"],
  ] },
  // S6c1c
  "sign-in-read-before-the-wait": { tests: ACC, edits: [[A, SIGNED, "  if (!signedIn) throw new HttpError(401, \"unauthorized\");\n"],
    [A, "  const made = await one<{ id: string }>(db,", "  const signedIn = await stillSignedIn(db, session.accountId, session.tokenHash);\n  const made = await one<{ id: string }>(db,"]] },
  "limit-of-four-and-a-half-seconds": one(ACC, A, "const ACCEPT_BUDGET_MS = 3_000;", "const ACCEPT_BUDGET_MS = 4_500;"),
  "limit-of-half-a-second": one([...ACC, ...BES], A, "const ACCEPT_BUDGET_MS = 3_000;", "const ACCEPT_BUDGET_MS = 500;"),
  "expired-end-rolled-back": one(ACC, A, "throw new HttpError(409, \"conflict\", true);", "throw new HttpError(409, \"conflict\");"),
  // S6c2
  "keys-of-the-asked-only": one(BES, A, "lockPairKeys(db, [requester, me], \"shared\")", "lockPairKeys(db, [me], \"shared\")"),
  "keys-of-the-asker-only": one(BES, A, "lockPairKeys(db, [requester, me], \"shared\")", "lockPairKeys(db, [requester], \"shared\")"),
  "row-before-the-keys": { tests: [...BES, "src/lock-sites"], edits: [
    [A, "  await lockPairKeys(db, [requester, me], \"shared\");\n", ""],
    [A, "  // An ended request is deleted after a while", "  await lockPairKeys(db, [requester, me], \"shared\");\n  // An ended request is deleted after a while"]] },
  // Changes the test only: the second halves also say what the yes waits for. Green on right code?
  "waits-asserted": { tests: BES, edits: WAITS },
  // The same with the row taken before the keys: do the forced orders notice it then?
  "waits-asserted-row-before-the-keys": { tests: BES, edits: [...WAITS,
    [A, "  await lockPairKeys(db, [requester, me], \"shared\");\n", ""],
    [A, "  // An ended request is deleted after a while", "  await lockPairKeys(db, [requester, me], \"shared\");\n  // An ended request is deleted after a while"]] },
  // Changes the test only: somebody else holds the key of all closings for 3.3 s, as accept.test.ts does for about 3 s.
  "closing-key-held-elsewhere": { tests: BES, edits: [[B, "      const first = await behind(yes(b!, ab), await closing(gone(a!, b!), \"second\"));",
    "      const foreign = await suite.pool.connect();\n      await foreign.query(\"BEGIN\");\n      await foreign.query(\"SELECT pg_advisory_xact_lock(0, 0)\");\n      setTimeout(() => void foreign.query(\"COMMIT\").then(() => foreign.release()), 3_300);\n      const first = await behind(yes(b!, ab), await closing(gone(a!, b!), \"second\"));"]] },
  "closing-leaves-the-call": one(BES, R, "  await endCallOf(tx, old.id); // the last step", "  // the last step"),
  "closing-does-not-queue": one(BES, R, "  await db.query(\"SELECT pg_advisory_xact_lock(0, 0)\");\n", ""),
  "ring-loser-reads-conflict": one(BES, "calls/routes.ts", "mineBusy ? \"conflict\" : \"receiving_off\"", "\"conflict\""),
  "busy-words-swapped": one([...BES, ...ACC], "talk/facts.ts", "  if (read.inLiveCall) return refuse(\"conflict\", \"busy\");\n  const decision", "  const decision"),
  "create-skips-held-rows": one(BES, "talk/routes.ts", "AND recipient = $1 AND NOT held)) ORDER BY id FOR UPDATE`", "AND recipient = $1 AND NOT held)) ORDER BY id FOR UPDATE SKIP LOCKED`"),
  "sweep-of-one": one(BES, A, "sweepTwo(services, [started.caller, started.callee])", "sweepTwo(services, [started.caller])"),
  "step-six-off": one([...BES, ...ACC], P, "const refusal = judgeAccept(again, kept);", "const refusal = call ? undefined : judgeAccept(again, kept);"),
};
