// REVIEW SCRIPT E7: the twin test of section 8, with the prototype. The other person's event stream and replies, ordinary end against block.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { buildApp } from "./app.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";
import { PairLockScenario, type User } from "./pair-lock-harness.js";
import { seedPracticeCall } from "./test-practice-call.js";

const out = (line: string) => process.stdout.write(`${line}\n`);
const suite = await isolatedDatabase();
const rooms = new Map<string, { nonce: string; sid: string }>();
const media: Media = { probe: async (id) => rooms.get(id) ?? null, open: async (id, nonce) => { const sid = `RM_${randomUUID()}`; rooms.set(id, { nonce, sid }); return sid; },
  occupied: async () => true, close: async (id) => { rooms.delete(id); }, rooms: async () => [], participants: async () => [], remove: async () => undefined };
const s = new PairLockScenario(suite, {}, media);
const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media });
const port = await app.listen({ port: 0, host: "127.0.0.1" }).then((url) => Number(new URL(url).port));
const send = (method: "GET" | "POST", url: string, user: User, payload?: object) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${user.sessionToken}` }, ...(payload ? { payload } : {}) });

async function watch(user: User) {
  const events: Record<string, unknown>[] = [];
  const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", user.sessionToken]);
  socket.addEventListener("message", (message) => { events.push(JSON.parse(String(message.data)) as Record<string, unknown>); });
  await new Promise<void>((resolve, reject) => { socket.addEventListener("open", () => resolve()); socket.addEventListener("error", () => reject(new Error("socket"))); });
  await sleep(100);
  return { events, close: () => socket.close() };
}
const word = (event: Record<string, unknown>) => {
  const request = event.request as { status: string } | undefined;
  return `${String(event.type)}${event.reason ? `/${String(event.reason)}` : ""}${request ? `[${request.status}]` : ""}`;
};

type Kind = "friend ringing" | "friend accepted" | "practice accepted" | "practice accepted, a friend request is open";
async function run(kind: Kind, by: "caller" | "callee", how: "ordinary" | "block") {
  const [caller, callee] = await s.users(2) as [User, User];
  let callId: string;
  const [actor, other] = by === "caller" ? [caller, callee] : [callee, caller];
  const w = await watch(other);
  if (kind.startsWith("friend")) {
    const id = await s.callEnabled(caller, callee);
    callId = ((await send("POST", "/v1/calls", caller, { friendshipId: id })).json() as { id: string }).id;
    if (kind === "friend accepted") await send("POST", `/v1/calls/${callId}/actions`, callee, { callId, action: "accept" });
  } else {
    callId = (await seedPracticeCall(suite.pool, caller.accountId, callee.accountId)).callId;
  }
  await sleep(150);
  if (kind.endsWith("open")) await send("POST", "/v1/friend-requests", other, { to: actor.accountId, introPromptId: "new_here" });
  const action = kind === "friend ringing" ? (by === "caller" ? "cancel" : "decline") : "end";
  const reply = how === "block" ? await send("POST", "/v1/blocks", actor, { accountId: other.accountId })
    : await send("POST", `/v1/calls/${callId}/actions`, actor, { callId, action });
  await sleep(200);
  const seen: string[] = [`events ${w.events.map(word).join(" > ")}`];
  const get = await send("GET", `/v1/calls/${callId}`, other);
  seen.push(`GET ${get.statusCode} ${(get.json() as { state?: string }).state}`);
  for (const each of ["accept", "decline", "cancel", "end"]) {
    const r = await send("POST", `/v1/calls/${callId}/actions`, other, { callId, action: each });
    seen.push(`${each} ${r.statusCode} ${(r.json() as { error?: string }).error ?? "ok"}`);
  }
  seen.push(`report ${(await send("POST", "/v1/reports", other, { targetAccountId: actor.accountId, context: "call", category: "other", callId })).statusCode}`);
  w.close();
  return { status: reply.statusCode, seen: seen.join(" | ") };
}

try {
  for (const kind of ["friend ringing", "friend accepted", "practice accepted", "practice accepted, a friend request is open"] as const) {
    for (const by of ["caller", "callee"] as const) {
      const [ordinary, block] = [await run(kind, by, "ordinary"), await run(kind, by, "block")];
      out(`${ordinary.seen === block.seen ? "EQUAL" : "DIFFERENT"}  ${kind}, by the ${by} (${ordinary.status}, ${block.status})`);
      out(`   ordinary: ${ordinary.seen}`);
      if (ordinary.seen !== block.seen) out(`   block:    ${block.seen}`);
    }
  }
  // Row 5: a block between the two transactions of POST /v1/calls. The second transaction is parked on a table lock.
  const [a, b] = await s.users(2) as [User, User];
  const id = await s.callEnabled(a, b);
  const w = await watch(b);
  await suite.pool.query(`CREATE FUNCTION review_block() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(0); RETURN NULL; END $$`);
  const start = send("POST", "/v1/calls", a, { friendshipId: id });
  // As soon as the row is visible the callee blocks: before the second transaction has run or the ring was sent.
  let blocked: Promise<{ statusCode: number }> | undefined;
  for (let i = 0; i < 400 && !blocked; i++) {
    if ((await suite.pool.query("SELECT 1 FROM calls WHERE friendship_id = $1", [id])).rowCount) blocked = send("POST", "/v1/blocks", b, { accountId: a.accountId });
  }
  const created = await start;
  await blocked;
  await sleep(200);
  out(`ROW 5 (best effort, by timing): POST ${created.statusCode} ${(created.json() as { state?: string }).state}; the callee's phone was ${w.events.some((e) => e.type === "call.ringing") ? "rung" : "never rung"}`);
  w.close();
} finally {
  await app.close();
  await s.finish();
  await suite.close();
}
