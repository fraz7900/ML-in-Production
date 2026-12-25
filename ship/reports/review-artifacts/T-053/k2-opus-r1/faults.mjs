// Faults of T-053 K2 and K2b: [file, text, planted text].
const DECIDE = ["src/staff/decide.test.ts"];
const SCAN = ["src/lock-sites.staff.test.ts"];
const one = (file, from, to, tests = DECIDE) => ({ tests, edits: [[file, from, to]] });

export const FAULTS = {
  // K2.
  "doubt-is-busy": one("staff/decide.ts", "if (!worked && error instanceof HttpError", "if (error instanceof HttpError"),
  "every-error-is-busy": one("staff/decide.ts", "if (!worked && error instanceof HttpError && error.status === 503)", "if (!worked)"),
  "raw-error-out": one("staff/decide.ts", "    throw new StaffStoreError();\n", "    throw error;\n"),
  "no-budget": one("staff/decide.ts", "    }, DECISION_BUDGET_MS);", "    });"),
  "successor-not-named": one("staff/decide.ts", "...(id !== accountId && { successor: id })", ""),
  "successor-one-move-only": one("staff/decide.ts", "const MAX_MOVES = 3;", "const MAX_MOVES = 1;"),
  "closed-is-not-found": one("staff/decide.ts", `if (!next) return "no_living_account";`, `if (!next) return "not_found";`),
  "talk-not-ended": one("staff/decide.ts", `const talk = await endTalkRequestsOf(db, SILENT, services.delivery, id, "withdrawn_staff");`, "const talk: string[] = [];"),
  "talk-ended-as-a-block": one("staff/decide.ts", `id, "withdrawn_staff");`, `id, "withdrawn_block");`),
  "friend-not-ended": one("staff/decide.ts", "const friend = await endRequestsOf(db, SILENT, services.delivery, id);", "const friend: string[] = [];"),
  "ban-ends-nothing": one("staff/decide.ts", `await setStatus(db, key, "banned", reason, null);\n      await endRequests(services, db, key.accountId);`, `await setStatus(db, key, "banned", reason, null);`),
  "ban-says-suspend": one("staff/decide.ts", `action: "ban"`, `action: "suspend"`),
  "ban-softened": one("staff/decide.ts", `status === "banned" ? "banned" : end`, `end`),
  "end-by-own-clock": one("staff/decide.ts", "end <= await dbNow(db)", "end <= new Date()"),
  "end-limit-gone": one("staff/decide.ts", "if (end && !(end.getTime() < END_LIMIT_MS))", "if (end && Number.isNaN(end.getTime()))"),
  "line-without-end": one("staff/decide.ts", ", ...(end && { suspendedUntil: end }) });", " });"),
  "line-without-reason": one("staff/decide.ts", `action: "ban", accountId: key.accountId, reason }`, `action: "ban", accountId: key.accountId, reason: "rules" }`),
  "line-names-the-asked": one("staff/decide.ts", `action: "suspend", accountId: key.accountId`, `action: "suspend", accountId`),
  "lift-keeps-the-reason": one("staff/decide.ts", `await setStatus(db, key, "active", null, null);`, `await db.query("UPDATE accounts SET status = 'active', suspended_until = NULL WHERE id = $1", [key.accountId]);`),
  "lift-writes-no-line": one("staff/decide.ts", `      await writeStaffLog(db, { staff, action: "lift", accountId: key.accountId });\n`, ""),
  "suspend-signs-out": one("staff/decide.ts", `await setStatus(db, key, "suspended", reason, end);`, `await setStatus(db, key, "suspended", reason, end);\n      await db.query("DELETE FROM sessions WHERE account_id = $1", [key.accountId]);`),
  "ban-signs-out": one("staff/decide.ts", `await setStatus(db, key, "banned", reason, null);`, `await setStatus(db, key, "banned", reason, null);\n      await db.query("DELETE FROM sessions WHERE account_id = $1", [key.accountId]);`),
  "preserve-again-says-done": one("staff/decide.ts", `? "already" : "not_found"`, `? "done" : "not_found"`),
  "preserve-writes-no-line": one("staff/decide.ts", `    await writeStaffLog(db, { staff, action: "preserve", reportId });\n`, ""),
  "preserve-moves-the-end": one("safety/routes.ts", " AND NOT preserved", ""),
  "status-end-to-the-asker-differs": one("staff/decide.ts", "await sayEnded(db, { friend, talk });", "await sayEnded(db, { friend, talk: [] });"),
  // K2b.
  "said-outside-the-transaction": one("staff/decide.ts", "await sayEnded(db, { friend, talk });", "const other = await services.pool.connect(); try { await sayEnded(other, { friend, talk }); } finally { other.release(); }"),
  "both-told": one("staff/tell.ts", "tellEnd(deliver, delivery, row, row.barred ?? undefined)", "tellEnd(deliver, delivery, row, undefined)"),
  "both-told-friend": one("staff/tell.ts", "requestUpdated(deliver, delivery, row, row.barred ?? undefined)", "requestUpdated(deliver, delivery, row, undefined)"),
  "open-ones-told": one("staff/tell.ts", " AND r.status <> 'pending'", ""),
  "not-in-order": one("staff/tell.ts", "last = last.then(() => change(", "last = Promise.resolve().then(() => change("),
  "talk-said-first": one("staff/tell.ts", `["friend", "talk"] as const`, `["talk", "friend"] as const`),
  "message-too-long": one("staff/tell.ts", "const IDS_PER_MESSAGE = 100;", "const IDS_PER_MESSAGE = 99;"),
  "failure-stops-the-chain": one("staff/tell.ts", "})).catch(() => delivery.warnDropped());", "}));"),
  "failure-not-warned": one("staff/tell.ts", ".catch(() => delivery.warnDropped());", ".catch(() => undefined);"),
  "told-inside-as-well": one("staff/decide.ts", "const SILENT: Deliver = Object.assign(() => undefined,", "const SILENT: Deliver = Object.assign((all: string[], run: (id: string) => unknown) => { for (const id of all) void run(id); },"),
  "told-late": one("staff/tell.ts", "last = last.then(() => change(", "last = last.then(() => new Promise((go) => setTimeout(go, 1500))).then(() => change("),
  "channel-not-heard": one("auth/revocations.ts", "      if (this.also) await client.query(`LISTEN ${this.also.channel}`);\n", ""),
  "revocations-lost": one("auth/revocations.ts", "if (notice.channel !== \"yaarian_session_revocation\" || !notice.payload) return;", "if (this.also || !notice.payload) return;", ["src/staff/decide.test.ts", "src/auth/suspended.test.ts", "src/auth/session-routes.test.ts"]),
  "barred-only-as-asker": one("staff/tell.ts", " WHEN b.status <> 'active' THEN r.${to}", ""),
  // The lock scan.
  "scan-decide-free": one("lock-sites.ts", `sources.get("staff/decide.ts")`, `sources.get("staff/decided.ts")`, SCAN),
};
