const T = ["src/talk/accept.test.ts"];
const one = (file, from, to) => ({ tests: T, edits: [[file, from, to]] });
const A = "talk/accept.ts";
const F = "talk/facts.ts";
const P = "calls/practice-start.ts";
const ACCEPT_ONLY = (from, to) => one(F, from, to);

export const FAULTS = {
  "call-lasts-another-time": one(P, "$6 * interval '1 minute'", "($6 + 1) * interval '1 minute'"),
  "second-reading-of-the-clock": one(P, "'accepted', $5::timestamptz, $5::timestamptz,", "'accepted', clock_timestamp(), $5::timestamptz,"),
  "digest-of-another-session": one(P, "acceptDigest(callId, accept.tokenHash)", "acceptDigest(callId, \"other\")"),
  "accepted-not-told": one(A, `  talkUpdated(deliver, services.delivery, { ...row, status: "accepted", call_id: call.id });\n`, ""),
  "no-room": one(A, "if (!call.room_ready_at) call = await prepareRoom(services, call.id);", ""),
  "no-503": one(A, "call.state === \"accepted\" && !call.room_ready_at) throw", "false) throw"),
  "held-is-found": one(A, " AND recipient = $2 AND NOT held", " AND recipient = $2"),
  "asker-may-accept": one(A, "recipient = $2 AND NOT held", "(recipient = $2 OR requester = $2) AND NOT held"),
  "row-not-read-again": one(A, "  if (row.status !== \"pending\") throw notPending();\n", ""),
  "no-row-lock": one(A, "WHERE id = $1 FOR UPDATE", "WHERE id = $1"),
  "no-pair-keys": one(A, "  await lockPairKeys(db, [requester, me], \"shared\");\n", ""),
  "expired-not-committed": one(A, "throw new HttpError(409, \"conflict\", true);", "throw new HttpError(409, \"conflict\");"),
  "own-state-before-the-end": one(F, `  if (kept.requestExpired) return "expired";
  const bar = ownBar(read.kindEnabled, read);
  if (bar) return bar;`, `  const bar = ownBar(read.kindEnabled, read);
  if (bar) return bar;
  if (kept.requestExpired) return "expired";`),
  "own-busy-in-one-word": ACCEPT_ONLY(`  if (read.inLiveCall) return refuse("conflict", "busy");\n`, ""),
  "asker-bar-forgotten": ACCEPT_ONLY("read.askerRestricted || read.restricted", "read.restricted"),
  "asker-email-forgotten": ACCEPT_ONLY("read.askerConfirmed && read.emailConfirmed", "read.emailConfirmed"),
  "asker-adult-forgotten": ACCEPT_ONLY("callerDeclaredAdult: read.callerDeclaredAdult", "callerDeclaredAdult: true"),
  "asked-adult-forgotten": ACCEPT_ONLY("calleeDeclaredAdult: read.calleeDeclaredAdult", "calleeDeclaredAdult: true"),
  "asker-suspension-forgotten": ACCEPT_ONLY("asker.status <> 'active' OR me.status <> 'active' AS", "me.status <> 'active' AS"),
  "block-forgotten": ACCEPT_ONLY("blockedEitherWay: read.blockedEitherWay", "blockedEitherWay: false"),
  "sign-in-of-asker-forgotten": ACCEPT_ONLY("otherReachable: read.otherReachable", "otherReachable: true"),
  "friends-forgotten": ACCEPT_ONLY("removed_at IS NULL AND account_a", "false AND account_a"),
  "asker-language-forgotten": ACCEPT_ONLY("${hasLanguageSql(\"asker\", \"$4\")} AND ", ""),
  "asked-language-forgotten": ACCEPT_ONLY(" AND ${hasLanguageSql(\"me\", \"$4\")} AS \"languageShared\"", " AS \"languageShared\""),
  "asker-busy-forgotten": ACCEPT_ONLY("read.askerInLiveCall || read.inLiveCall", "read.inLiveCall"),
  "limit-as-at-the-create": ACCEPT_ONLY("read.today <= limits.TALK_REQUESTS_PER_DAY", "read.today < limits.TALK_REQUESTS_PER_DAY"),
  "no-daily-limit": ACCEPT_ONLY("read.today <= limits.TALK_REQUESTS_PER_DAY && ", ""),
  "insert-raises": one(P, " ON CONFLICT DO NOTHING RETURNING *", " RETURNING *"),
  "loser-commits": one(P, `if (refusal && refusal !== "expired") throw new HttpError(refusal.code === "unauthorized" ? 401 : 409,
    refusal.code, false, refusal.logCode);`, `if (refusal && refusal !== "expired") throw new HttpError(refusal.code === "unauthorized" ? 401 : 409,
    refusal.code, true, refusal.logCode);`),
  "no-step-6": one(P, "const refusal = judgeAccept(again, kept);", "const refusal = call ? undefined : judgeAccept(again, kept);"),
};
