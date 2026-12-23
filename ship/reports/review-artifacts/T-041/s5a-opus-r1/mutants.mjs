const end = "/src/calls/end.ts";
const routes = "/src/calls/routes.ts";
const safety = "/src/safety/routes.ts";

export const MUTANTS = {
  reason: { file: end, from: `by === null ? "ended" : "hangup", cause, closeRoom`, to: `cause === "blocked" || by === null ? "ended" : "hangup", cause, closeRoom` },
  swap: { file: end, from: `by === fresh.callee ? "declined"`, to: `(by === fresh.callee) !== (cause === "blocked") ? "declined"` },
  cause: { file: safety, from: `cause: "blocked"`, to: `cause: "lost"` },
  noExpire: { file: end, from: `const fresh = await expireCall(db, services, deliver, call, now, closeRoom);`, to: `const fresh = call as CallRow;` },
  laterExpire: { file: routes, from: `plannedPassed ? "time_up" : "lost", closeRoom)`, to: `plannedPassed ? "time_up" : "lost")` },
  laterRing: { file: end, from: `await closeCallRoom(db, deliver, services, fresh.id, closeRoom);`, to: `await closeCallRoom(db, deliver, services, fresh.id, "now");` },
  laterFinish: { file: end, from: `"hangup", cause, closeRoom);`, to: `"hangup", cause);` },
  laterSecond: { file: end, from: `fresh, await dbNow(db), closeRoom);`, to: `fresh, await dbNow(db));` },
  noRoomRing: { file: end, from: `await closeCallRoom(db, deliver, services, fresh.id, closeRoom);`, to: `` },
  noRingGuard: { file: end, from: `AND ring_expires_at > clock_timestamp() RETURNING *`, to: `RETURNING *` },
  expiredReply: { file: routes, from: `if (ended.state === "expired") throw new HttpError(409, "ring_expired", true);`, to: `` },
  expiredNoCommit: { file: routes, from: `if (ended.state === "expired") throw new HttpError(409, "ring_expired", true);`, to: `if (ended.state === "expired") throw new HttpError(409, "ring_expired");` },
  oneSideTalk: { file: safety, from: `WHERE status = 'pending' AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))`, to: `WHERE status = 'pending' AND (requester = $1 AND recipient = $2) AND $2 = $2` },
  talkOtherSide: { file: safety, from: `WHERE status = 'pending' AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))`, to: `WHERE status = 'pending' AND (requester = $2 AND recipient = $1)` },
  talkAll: { file: safety, from: `WHERE status = 'pending' AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))`, to: `WHERE status = 'pending' AND (requester IN ($1, $2) OR recipient IN ($1, $2))` },
  talkClosedAt: { file: safety, from: `GREATEST(clock_timestamp(), created_at)`, to: `clock_timestamp()` },
  defaultCause: { file: routes, from: `cause: CallEndKind = "lost"`, to: `cause: CallEndKind = "hangup"` },
  eventOnlyOne: { file: end, from: `deliver([fresh.caller, fresh.callee]`, to: `deliver([fresh.caller]` },
  sharedKey: { file: "/src/db.ts", from: `await lockPairKeys(db, [a, b], "exclusive");`, to: `await lockPairKeys(db, [a, b], "shared");` },
  blockNoLock: { file: safety, from: `AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) FOR UPDATE`, to: `AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1))` },
  blockOneSide: { file: safety, from: `AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) FOR UPDATE`, to: `AND (caller = $1 AND callee = $2) FOR UPDATE` },
};
