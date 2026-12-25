import { createHash, randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { AccessToken } from "livekit-server-sdk";
import type { Pool } from "pg";

// Shared fixtures for the T-019.1d join-check tests: an eligible call with its generation, and stored join events.

export interface World {
  id: string; caller: string; callee: string; friendship: string; sid: string; nonce: string;
  identity: { caller: string; callee: string };
}

export async function createWorld(pool: Pool, state = "accepted"): Promise<World> {
  const [caller, callee] = [newOpaqueId("acct"), newOpaqueId("acct")].sort((x, y) => (x < y ? -1 : 1)) as [string, string];
  const w: World = { id: newOpaqueId("call"), caller, callee, friendship: newOpaqueId("fr"), sid: `RM_${randomUUID()}`,
    nonce: newOpaqueId("room"), identity: { caller: newOpaqueId("cp"), callee: newOpaqueId("cp") } };
  for (const id of [caller, callee]) {
    await pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1,$2,'2026-12-16',true)",
      [id, `jc_${randomUUID().slice(0, 12)}`]);
  }
  await pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1,$2,$3,clock_timestamp(),clock_timestamp())",
    [w.friendship, caller, callee]);
  await pool.query("INSERT INTO consents (friendship_id, account_id) VALUES ($1,$2),($1,$3)", [w.friendship, caller, callee]);
  await pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at,
    room_ready_at, room_provisioned_once, room_nonce, room_sid) VALUES ($1,$2,$3,$4,$5,clock_timestamp(),
    clock_timestamp() + interval '60 seconds', clock_timestamp(), clock_timestamp(), true, $6, $7)`,
  [w.id, w.friendship, caller, callee, state, w.nonce, w.sid]);
  await pool.query("INSERT INTO call_participants VALUES ($1,$2,$3),($1,$4,$5)", [w.id, caller, w.identity.caller, callee, w.identity.callee]);
  return w;
}

export interface JoinOverrides { rs?: string; identity?: string; room?: string }

// A stored participant_joined (state pending, work check) for the callee unless overridden.
export async function insertJoin(pool: Pool, w: World, over: JoinOverrides = {}): Promise<{ id: string; participantSid: string }> {
  const id = `EV_${randomUUID()}`;
  const participantSid = `PA_${randomUUID()}`;
  await pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
    VALUES ($1,'participant_joined',$2,$3,$4,$5,$6)`,
  [id, Math.floor(Date.now() / 1000), over.room ?? w.id, over.rs ?? w.sid, over.identity ?? w.identity.callee, participantSid]);
  return { id, participantSid };
}

// F-T-019-1926: wait until a decision is inside its paused denial UPDATE (it then holds the call row lock), instead
// of assuming a sleep was long enough under load. F-T-019-1927: pg_stat_activity is database-wide, so only sessions with
// this pool's application_name (the suite's schema, set by isolatedDatabase) count; another suite's identical UPDATE
// must not release the wait early.
export async function waitForPausedDenial(pool: Pool): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const { rowCount } = await pool.query(`SELECT 1 FROM pg_stat_activity WHERE state = 'active' AND pid <> pg_backend_pid()
      AND datname = current_database() AND application_name = current_setting('application_name')
      AND application_name <> '' AND query LIKE 'UPDATE livekit_inbox SET work = ''remove''%'`);
    if (rowCount) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the decision never reached its denial write");
}

// POST a LiveKit webhook signed with the dev key pair to a webhook app on `port`.
export async function postSigned(port: number, payload: object): Promise<{ status: number; body: string }> {
  const body = Buffer.from(JSON.stringify(payload));
  const jwt = new AccessToken("devkey", "secret", { ttl: 60 }); // pragma: allowlist secret
  jwt.sha256 = createHash("sha256").update(body).digest("base64");
  const res = await fetch(`http://127.0.0.1:${port}/internal/livekit`, { method: "POST", body,
    headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } });
  return { status: res.status, body: await res.text() };
}

export const joinedEvent = (w: World, participantSid: string, identity = w.identity.callee) => ({
  id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
  room: { name: w.id, sid: w.sid }, participant: { identity, sid: participantSid },
});
