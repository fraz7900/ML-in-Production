const T = ["src/talk/accept-beside.test.ts"];
const one = (file, from, to) => ({ tests: T, edits: [[file, from, to]] });
const A = "talk/accept.ts";
const P = "calls/practice-start.ts";
const E = "talk/end.ts";

export const FAULTS = {
  "facts-read-before-the-row": { tests: T, edits: [
    [A, "  const row = await one<TalkRow>",
      "  const early = await readAccept(db, { requester, me, tokenHash: session.tokenHash, language: \"en\", requestId: id });\n  const row = await one<TalkRow>"],
    [A, "const read = await readAccept(db, accept);", "const read = early;"],
    [P, "const refusal = judgeAccept(again, kept);", "const refusal = call ? undefined : judgeAccept(again, kept);"],
  ] },
  "no-row-lock": one(A, "WHERE id = $1 FOR UPDATE\"", "WHERE id = $1\""),
  "insert-without-on-conflict": one(P, " ON CONFLICT DO NOTHING RETURNING *", " RETURNING *"),
  "no-pair-keys": one(A, "  await lockPairKeys(db, [requester, me], \"shared\");\n", ""),
  "receiving-off-stops-a-yes": one("talk/facts.ts", "me.status <> 'active' AS \"eitherSuspended\"",
    "me.status <> 'active' OR NOT me.receive_calls AS \"eitherSuspended\""),
  "closing-ends-no-request": one("auth/replace.ts", "  await endTalkRequestsOf(db, deliver, delivery, old.id);\n", ""),
  "block-ends-no-request": one("safety/routes.ts", "      await endTalkRequestsBetween(db, deliver, delivery, me, other);\n", ""),
  "requests-after-the-call-in-a-closing": { tests: [...T, "src/talk/block-closing.test.ts", "src/lock-sites"], edits: [["auth/replace.ts",
    "  await endTalkRequestsOf(db, deliver, delivery, old.id);\n  await endCallOf(tx, old.id); // the last step that can wait (design of S6)\n",
    "  await endCallOf(tx, old.id); // the last step that can wait (design of S6)\n  await endTalkRequestsOf(db, deliver, delivery, old.id);\n"]] },
  "sweep-waits-for-a-held-row": one(E, "ORDER BY r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED)", "ORDER BY r.id LIMIT 100 FOR UPDATE OF r)"),
  "no-sweep-after-a-yes": one(A, "if (started) await sweepTwo(services, [started.caller, started.callee]);", ""),
};
