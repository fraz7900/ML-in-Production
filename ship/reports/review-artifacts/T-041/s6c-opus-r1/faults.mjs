// Own faults of the Opus review (S6c0, S6c1a, S6c1b). Lane "closing" uses the database-wide closing key: one after another.
const ACC = ["src/talk/accept.test.ts"];
const END = ["src/talk/end.test.ts"];
const BC = ["src/talk/block-closing.test.ts"];
const A = "talk/accept.ts", F = "talk/facts.ts", P = "calls/practice-start.ts", E = "talk/end.ts", V = "talk/view.ts";
const acc = (file, from, to) => ({ lane: "free", tests: ACC, edits: [[file, from, to]] });
const again = (field) => acc(P, "const refusal = judgeAccept(again, kept);", `const refusal = judgeAccept({ ...again, ${field} }, kept);`);
const NOW = "((who, run) => who.forEach((one) => void run(one))) as unknown as Deliver";
const EVENT = `deliver(told.filter((account) => account !== closed),`;

export const FAULTS = {
  // S6c1a
  "step6-block": again("blockedEitherWay: false"),
  "step6-asker-barred": again("askerRestricted: false"),
  "step6-own-bar": again("restricted: false"),
  "step6-own-email": again("emailConfirmed: true"),
  "step6-asker-email": again("askerConfirmed: true"),
  "step6-asker-signed-out": again("otherReachable: true"),
  "step6-language": again("languageShared: true"),
  "told-before-commit": acc(A, "  talkUpdated(deliver, services.delivery, { ...row, status: \"accepted\"",
    `  talkUpdated(${NOW}, services.delivery, { ...row, status: "accepted"`),
  "expired-told-before-commit": acc(A, "talkUpdated(deliver, services.delivery, ended!)", `talkUpdated(${NOW}, services.delivery, ended!)`),
  "person-limit-forgotten": acc(F, " && read.toThem <= limits.TALK_REQUESTS_PER_PERSON_PER_DAY };", " };"),
  "refusal-not-logged": acc(A, "refusal.code, false, refusal.logCode);", "refusal.code, false);"),
  "busy-not-logged": acc(P, "\"not_available\", false, \"busy\");", "\"not_available\", false);"),
  "end-before-its-start": acc(P, "closed_at = GREATEST($2::timestamptz, created_at) WHERE", "closed_at = $2::timestamptz WHERE"),
  "expired-before-its-start": acc(A, "closed_at = GREATEST($2::timestamptz, created_at) WHERE", "closed_at = $2::timestamptz WHERE"),
  "pair-key-exclusive": { lane: "free", tests: [...ACC, "src/lock-sites"], edits: [[A, "[requester, me], \"shared\"", "[requester, me], \"exclusive\""]] },
  "sign-in-forgotten-first-read": acc(F, "  if (!read.signedIn) return refuse(\"unauthorized\");\n  if (kept.requestExpired)", "  if (kept.requestExpired)"),
  // S6c1b
  "repeat-does-not-end-the-call": acc(A, "const fresh = await expireCall(db, services, deliver, locked.call, locked.now);", "const fresh = locked.call;"),
  "repeat-end-rolled-back": acc(A, "throw new HttpError(409, \"conflict\", true, decision.reason);", "throw new HttpError(409, \"conflict\", false, decision.reason);"),
  "repeat-reason-not-logged": acc(A, "true, decision.reason);", "true);"),
  "cleanup-pending-ignored": acc(A, " || call.cleanupPending) throw", ") throw"),
  "repeat-by-the-asker-session": acc(A, "AND recipient = $2 AND NOT held\", [id, me]);",
    "AND (recipient = $2 OR (requester = $2 AND status = 'accepted')) AND NOT held\", [id, me]);"),
  "sweep-also-for-a-repeat": acc(A, "if (started) await sweepTwo(services, [started.caller, started.callee]);",
    "await sweepTwo(services, [call.caller, call.callee]);"),
  // S6c0: faults of the two reviews before
  "one-side-told": { lane: "free", tests: END, edits: [[V, EVENT, "deliver(told.slice(0, 1).filter((account) => account !== closed),"]] },
  "c0-refused-row-silent": { lane: "free", tests: END, edits: [[E, "    delivery.warnEventRefused();\n", ""]] },
  "c0-sweep-asked-side-callee": { lane: "free", tests: END, edits: [[E, "OR (NOT r.held AND ${inCall(\"r.recipient\")})\n", "\n"]] },
  "c0-sweep-sees-rings": { lane: "free", tests: END, edits: [[E, "WHERE c.state = 'accepted' AND ${who}", "WHERE c.state IN ('ringing','accepted') AND ${who}"]] },
  "c0-key-exclusive": { lane: "free", tests: END, edits: [[E, "[two.requester, two.recipient], \"shared\"", "[two.requester, two.recipient], \"exclusive\""]] },
  "c0-closing-tells-the-closed": { lane: "closing", tests: BC, edits: [[E, "tellEnd(deliver, delivery, row, id);", "tellEnd(deliver, delivery, row);"]] },
  "c0-closing-forgets-held": { lane: "closing", tests: BC, edits: [[E, "endOpen(\"requester = $1 OR recipient = $1\"", "endOpen(\"NOT held AND (requester = $1 OR recipient = $1)\""]] },
  "c0-block-tells-early": { lane: "closing", tests: BC, edits: [[E, "(BETWEEN_SQL, [a, b])).rows) tellEnd(deliver,", `(BETWEEN_SQL, [a, b])).rows) tellEnd(${NOW},`]] },
  "c0-closing-tells-early": { lane: "closing", tests: BC, edits: [[E, "(OF_SQL, [id])).rows) tellEnd(deliver,", `(OF_SQL, [id])).rows) tellEnd(${NOW},`]] },
  "c0-expired-by-the-start": { lane: "closing", tests: BC, edits: [[E, "CASE WHEN r.expires_at <= clock_timestamp() THEN 'expired' ELSE '${status}'", "CASE WHEN r.expires_at <= now() THEN 'expired' ELSE '${status}'"]] },
  "c0-end-is-the-start": { lane: "closing", tests: BC, edits: [[E, "GREATEST(clock_timestamp(), r.created_at) FROM open", "r.created_at FROM open"]] },
  "c0-block-reads-cancelled": { lane: "closing", tests: BC, edits: [[V, `SHOWN_STATUSES.includes(row.status) ? row.status : "closed"`,
    `row.status === "withdrawn_block" ? "cancelled" : SHOWN_STATUSES.includes(row.status) ? row.status : "closed"`]] },
};
