// F-T-027-201 reproduction (Opus second review, T-027 slice 1, PR #61 head 711e0ef).
// Run from projects/yaarian/services/backend after `npm ci --ignore-scripts && npm run build:shared` (from
// projects/yaarian) with the compose stack up:
//   NODE_ENV=test node --import tsx <this file>
// It uses the real backend app, real Postgres and Redis. PR #61 has no DELETE route yet, so the unfriend fixture
// applies the effect the contract states (friendship removed_at set, both consent rows deleted); the block fixture
// uses the real POST /v1/blocks. It then compares what the ex-friend Y sees of X on profile and discovery.
// Expected by the contract text "the request path can tell an unfriend from a block" (sole named exception):
// profile and discovery equal. Actual: after a block Y gets 404 and X is absent from discovery; after an
// unfriend Y gets 200 and X is listed. The final assertion fails on purpose.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import path from "node:path";

const src = (file) => pathToFileURL(path.resolve(process.cwd(), "src", file)).href;
const { buildApp } = await import(src("app.ts"));
const { isolatedDatabase } = await import(src("test-db.ts"));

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
    installId: randomUUID(), handle: `opus_moth_${++counter}`, clientVersion: "1.0.0",
    acceptedTermsVersion: "2026-12-16", declaredAdult: true,
  });
  assert.equal(r.statusCode, 201);
  const u = r.json();
  const p = await send("PUT", "/v1/me/profile", u, { interests: [], languages: ["en"] });
  assert.equal(p.statusCode, 200, p.body);
  return u;
}
async function friends(a, b) {
  const req = (await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" })).json();
  const acc = await send("POST", `/v1/friend-requests/${req.id}/actions`, b, { requestId: req.id, action: "accept" });
  assert.equal(acc.statusCode, 200, acc.body);
  return (await send("GET", "/v1/friendships", a)).json().items.find((f) => f.friend === b.accountId).id;
}
async function observe(kind) {
  const x = await user(), y = await user();
  const id = await friends(x, y);
  if (kind === "block") assert.equal((await block(x, y)).statusCode, 204);
  else {
    await db.pool.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [id]);
    await db.pool.query("DELETE FROM consents WHERE friendship_id = $1", [id]);
  }
  const profile = (await send("GET", `/v1/profiles/${x.accountId}`, y)).statusCode;
  let listed = false, cursor;
  do {
    const page = (await send("GET", `/v1/discovery?languages=en&limit=50${cursor ? `&cursor=${cursor}` : ""}`, y)).json();
    listed ||= page.items.some((card) => card.accountId === x.accountId);
    cursor = page.nextCursor;
  } while (cursor && !listed);
  const chat = (await send("GET", `/v1/friendships/${id}/messages`, y)).statusCode;
  const consent = (await send("GET", `/v1/friendships/${id}/call-consent`, y)).statusCode;
  return { friendshipRoutes: { chat, consent }, account: { profile, listedInDiscovery: listed } };
}
const block = (from, to) => send("POST", "/v1/blocks", from, { accountId: to.accountId });
try {
  const unfriend = await observe("unfriend");
  const blocked = await observe("block");
  console.log(JSON.stringify({ unfriend, block: blocked }));
  assert.deepEqual(unfriend.friendshipRoutes, blocked.friendshipRoutes, "friendship routes match (contract holds)");
  assert.deepEqual(unfriend.account, blocked.account, "F-T-027-201: profile/discovery distinguish unfriend from block");
} finally {
  await app.close();
  await db.close();
}
