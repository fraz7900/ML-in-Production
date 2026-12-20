// F-T-027-202 reproduction (Opus second review, T-027 slice 1, PR #61 head 711e0ef).
// Run from projects/yaarian/services/backend after `npm ci --ignore-scripts && npm run build:shared` (from
// projects/yaarian) with the compose stack up:
//   NODE_ENV=test node --import tsx <this file>
// Real backend app, Postgres and Redis. Shows that a not-removed friendship whose friend is suspended is treated as
// "not active" by lockActiveFriendship (404) but as a party row by lockFriendship, is hidden from the unfriender's
// GET /v1/friendships while the friend is suspended, and comes back (with its consent rows) after reinstatement.
// The contract comment does not say what DELETE does for this row: "answers 204 and changes nothing" (idempotent
// branch) and "removes it" are both readings of the current text. The script passes when the hazard is present;
// the proposed slice 2 test is in the finding (s1-opus-findings.json).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import path from "node:path";

const src = (file) => pathToFileURL(path.resolve(process.cwd(), "src", file)).href;
const { buildApp } = await import(src("app.ts"));
const { isolatedDatabase } = await import(src("test-db.ts"));
const { lockActiveFriendship, lockFriendship } = await import(src("friends.ts"));

const db = await isolatedDatabase();
const media = { async probe() { return null; }, async open() {}, async occupied() { return false; }, async close() {} };
const app = buildApp({ ...db, media });
let counter = 0;
const send = (method, url, user, payload) => app.inject({
  method, url, ...(payload ? { payload } : {}),
  ...(user ? { headers: { authorization: `Bearer ${user.sessionToken}` } } : {}),
});
async function user() {
  const r = await send("POST", "/v1/accounts", undefined, {
    installId: randomUUID(), handle: `opus_wren_${++counter}`, clientVersion: "1.0.0",
    acceptedTermsVersion: "2026-12-16", declaredAdult: true,
  });
  assert.equal(r.statusCode, 201);
  return r.json();
}
const listed = async (me, other) =>
  (await send("GET", "/v1/friendships", me)).json().items.some((f) => f.friend === other.accountId);
try {
  const x = await user(), y = await user();
  const req = (await send("POST", "/v1/friend-requests", x, { to: y.accountId, introPromptId: "new_here" })).json();
  assert.equal((await send("POST", `/v1/friend-requests/${req.id}/actions`, y,
    { requestId: req.id, action: "accept" })).statusCode, 200);
  const id = (await send("GET", "/v1/friendships", x)).json().items[0].id;
  await db.pool.query("INSERT INTO consents (friendship_id, account_id) VALUES ($1,$2),($1,$3)", [id, x.accountId, y.accountId])
    .catch((e) => console.log("consent seed skipped:", e.message));

  await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [y.accountId]);
  const client = await db.pool.connect();
  let active, party;
  try {
    await client.query("BEGIN");
    active = await lockActiveFriendship(client, id, x.accountId).then(() => "ok", (e) => `${e.status} ${e.code}`);
    party = await lockFriendship(client, id, x.accountId).then(({ friendship }) => friendship.removed_at === null ? "party row, not removed" : "removed");
    await client.query("ROLLBACK");
  } finally { client.release(); }
  const hiddenWhileSuspended = !(await listed(x, y));
  await db.pool.query("UPDATE accounts SET status = 'active' WHERE id = $1", [y.accountId]);
  const back = await listed(x, y);
  const consents = (await db.pool.query("SELECT count(*)::int AS n FROM consents WHERE friendship_id = $1", [id])).rows[0].n;
  console.log(JSON.stringify({ lockActiveFriendship: active, lockFriendship: party, hiddenWhileSuspended, reappearsAfterReinstatement: back, consents }));
  assert.equal(party, "party row, not removed");
  // Evidence for the ambiguity (all pass today): the row is live, the "active" check refuses it, it is hidden while
  // the friend is suspended and returns with both consents on reinstatement. A DELETE built on the "active" check
  // (or treating this row as the idempotent "already removed" case) would answer 204 and leave it to come back.
  assert.equal(active, "404 not_found");
  assert.equal(hiddenWhileSuspended && back && consents === 2, true);
  console.log("F-T-027-202 reproduced: slice 2 U3 must add 'DELETE while the friend is suspended removes the row'");
} finally {
  await app.close();
  await db.close();
}
