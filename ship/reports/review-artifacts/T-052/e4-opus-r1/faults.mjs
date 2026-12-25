// Faults of T-052 E4 that the builder did not name: [file, text, planted text].
const DELETE = ["src/auth/delete-account.test.ts", "src/staff/decide.test.ts"];
const D = "auth/delete-account.ts";
const C = "auth/close-account.ts";
const one = (file, from, to, tests = DELETE) => ({ tests, edits: [[file, from, to]] });

const CLOSING = ["src/auth/close-account.test.ts", "src/calls-closing.test.ts", "src/talk/block-closing.test.ts", "src/auth/replace.test.ts"];

export const FAULTS = {
  // The green ones of the first run, under the tests of the shared closing.
  "b-talk-says-staff": one(C, "await endTalkRequestsOf(db, deliver, delivery, accountId);", `await endTalkRequestsOf(db, deliver, delivery, accountId, "withdrawn_staff");`, CLOSING),
  "b-ring-room-now": one(C, `closeRoom: "later" });`, `closeRoom: "now" });`, CLOSING),
  "b-call-ends-as-staff": one(C, `cause: "hangup", by: accountId, closeRoom`, `cause: "staff", by: accountId, closeRoom`, CLOSING),
  "control": one(D, "export const ERASE_WITHIN_DAYS = 30;", "export const ERASE_WITHIN_DAYS = 30; // planted"),
  // The row under the key is not read again: only the first look counts.
  "no-second-look": one(D, "const session = await lookupSession(db, signedIn.tokenHash);", "const session: Session | undefined = signedIn;"),
  // A sign-in that has run out may ask again for its answer, but so may one that never deleted.
  "answer-by-account": one(D, "WHERE sign_in_hash = $1 AND sign_in_kept_until > clock_timestamp()`, [tokenHash]);",
    "WHERE (sign_in_hash = $1 OR account_id = (SELECT account_id FROM sessions WHERE token_hash = $1)) AND sign_in_kept_until > clock_timestamp()`, [tokenHash]);"),
  "barred-keeps-sessions": one(C, "  const { accountId } = await signOut(tx.db, key, heldCall);\n  await between();", "  checkKey(tx.db, key);\n  const { accountId } = key;\n  await between();"),
  "talk-not-ended": one(C, "  await endTalkRequestsOf(db, deliver, delivery, accountId);\n", ""),
  "talk-says-staff": one(C, "await endTalkRequestsOf(db, deliver, delivery, accountId);", `await endTalkRequestsOf(db, deliver, delivery, accountId, "withdrawn_staff");`),
  "lift-leaves-no-line": one("staff/decide.ts", `        await closeRow(db, key, "not-closed");`, `        await closeRow(db, key, "not-closed"); return;`),
  "redis-down-deletes": one(D, "(error: unknown) => error);", "(error: unknown) => (error as { status?: number }).status === 503 ? undefined : error);"),
  "limit-for-all": one(D, `rate.check("accountDeletion", accountId)`, `rate.check("accountDeletion", "all")`),
  "stores-the-key": one(D, "`, [accountId, tokenHash, ERASE_WITHIN_DAYS", "`, [accountId, `${tokenHash} `, ERASE_WITHIN_DAYS"),
  "no-cache-header": one(D, `app.delete("/v1/account", noStore, async`, `app.delete("/v1/account", async`),
  "event-tells": one(C, "  await endCallOf(tx, accountId, heldCall); // the last step that can wait (design of S6)",
    "  await endCallOf(tx, accountId, heldCall); deliver([accountId], (to) => { console.info(JSON.stringify({ error: \"deleted\", to })); });"),
  "ring-room-now": one(C, `closeRoom: "later" });`, `closeRoom: "now" });`),
  "call-by-other": one(C, `cause: "hangup", by: accountId, closeRoom`, `cause: "hangup", by: call.caller === accountId ? call.callee : call.caller, closeRoom`),
  "call-ends-as-staff": one(C, `cause: "hangup", by: accountId, closeRoom`, `cause: "staff", by: accountId, closeRoom`),
  "handle-freed": one(C, "install_hash = NULL,\n      line_id", "install_hash = NULL, handle = 'closed.' || id,\n      line_id"),
  "line-not-new": one("auth/replace.ts", "if (!found && config.INVITATION_REQUIRED) {", "if (!found && config.INVITATION_REQUIRED && !await one(db, \"SELECT 1 FROM account_erasures\")) {"),
  "suspended-without-row": one("auth/delete-account.ts", "await endForBarred(tx, key, { between: write,", "await endForBarred(tx, key, { between: async () => { dueAt = new Date(Date.now() + 1); },"),
  "scan-file-gone": one("lock-sites.ts", `["auth/delete-account.ts", "T-052"]`, `["auth/deleted-account.ts", "T-052"]`, ["src/lock-sites.staff.test.ts"]),
};
