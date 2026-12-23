// REVIEW: single breakages, applied in memory while a file loads. No file of the repository is changed.
const replace = "/src/auth/replace.ts";
const calls = "/src/calls/routes.ts";
const rooms = "/src/rooms/routes.ts";
const app = "/src/app.ts";
const last = "  await endRequestsOf(db, deliver, delivery, old.id);\n  await endCallOf(tx, old.id); // the last step that can wait (design of S6)\n";
const signIn = `      const signedIn = await one(db, "SELECT 1 FROM sessions WHERE token_hash = $1 AND expires_at > clock_timestamp()",
        [session.tokenHash]);
      if (!signedIn) throw new HttpError(401, "unauthorized");
`;
const races = "/src/calls-end-races.test.ts";
export const MUTANTS = {
  // Not a breakage: who had the row in each round (still live after both are done: the closing had to skip it), how long the
  // two took, and how many clean-ups were due before this round's own one (one pass takes the ten oldest).
  countSkips: { file: races, from: `      const [, reply] = await Promise.all([first(call, round), other(call)]);
      expect(replies).toContain(reply);
`, to: `      const ahead = (await pool.query("SELECT count(*)::int AS n FROM room_cleanup WHERE call_id <> $1 AND retry_at <= clock_timestamp()", [call.id])).rows[0].n;
      const began = Date.now();
      const [, reply] = await Promise.all([first(call, round), other(call)]);
      const now = (await pool.query("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0].state;
      process.stdout.write("ROUND " + expect.getState().currentTestName!.split(" > ").at(-1)!.slice(0, 48) + " | " + round + " " + (now === "accepted" || now === "ringing" ? "skipped" : "ended") + " " + (Date.now() - began) + "ms due before " + ahead + "\\n");
      expect(replies).toContain(reply);
` },
  noEnd: { file: replace, from: "  await endCallOf(tx, old.id); //", to: "  //" },
  waits: { file: replace, from: " FOR UPDATE SKIP LOCKED\n  `, [accountId]", to: " FOR UPDATE\n  `, [accountId]" },
  noLock: { file: replace, from: " FOR UPDATE SKIP LOCKED\n  `, [accountId]", to: "\n  `, [accountId]" },
  closeNow: { file: replace, from: 'closeRoom: "later"', to: 'closeRoom: "now"' },
  byNobody: { file: replace, from: "by: accountId", to: "by: null" },
  causeStaff: { file: replace, from: 'cause: "hangup"', to: 'cause: "staff"' },
  callerOnly: { file: replace, from: "(caller = $1 OR callee = $1)", to: "caller = $1" },
  callFirst: { file: replace, from: last, to: "  await endCallOf(tx, old.id);\n  await endRequestsOf(db, deliver, delivery, old.id);\n" },
  missedAlways: { file: calls, from: "async () => (await pool.query(\"SELECT 1 FROM accounts WHERE id = $1 AND status <> 'closed'\", [account])).rowCount === 1", to: "async () => true" },
  missedActiveOnly: { file: calls, from: "status <> 'closed'", to: "status = 'active'" },
  missedRequestPool: { file: calls, from: "services.sendPool ?? services.pool", to: "services.pool" },
  sendPoolGone: { file: app, from: "sendPool: pool, ", to: "" },
  signInGone: { file: rooms, from: signIn, to: "" },
  signInNoExpiry: { file: rooms, from: "token_hash = $1 AND expires_at > clock_timestamp()\"", to: "token_hash = $1\"" },
  signInBeforeStoring: { file: rooms, from: 'if (!signedIn) throw new HttpError(401, "unauthorized");', to: 'if (!signedIn) throw new HttpError(401, "unauthorized", true);' },
};
