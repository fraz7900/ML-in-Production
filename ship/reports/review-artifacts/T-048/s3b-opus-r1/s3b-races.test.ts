// Reviewer (Opus, T-048 S3b round 1): requests made and answered in the same moment as the closing, beside a block.
import { randomUUID } from "node:crypto";

import { RegisterResponse } from "@yaarian/shared";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { expireRequests } from "../friends.js";
import { isolatedDatabase } from "../test-db.js";

let handles = 0;
const handle = () => `pg_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;

describe("reviewer S3b, races", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let redis: Redis;
  beforeAll(async () => { db = await isolatedDatabase(); app = buildApp({ ...db }); redis = new Redis(db.config.REDIS_URL); });
  afterAll(async () => { await app?.close(); await redis?.quit(); await db?.close(); });
  const register = (phone: string) => app.inject({ method: "POST", url: "/v1/accounts",
    payload: { installId: phone, handle: handle(), clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  const create = async (phone: string = randomUUID()) => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
    return RegisterResponse.parse((await register(phone)).json());
  };
  const send = (user: RegisterResponse, url: string, payload: object) => app.inject({ method: "POST", url, payload,
    headers: { authorization: `Bearer ${user.sessionToken}` } });
  const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it("K1 forty rounds: new requests, a cancel, an overdue request and the sweep against a closing or a block", async () => {
    const replies: Record<string, Set<string>> = { closing: new Set(), block: new Set() };
    for (let round = 0; round < 40; round++) {
      const end = round % 2 === 0 ? "closing" : "block";
      const phone = randomUUID();
      const old = await create(phone);
      const [asker, canceller, overdue] = [await create(), await create(), await create()];
      const ask = (from: RegisterResponse) => send(from, "/v1/friend-requests", { to: old.accountId, introPromptId: "new_here" });
      const open = (await ask(canceller)).json().id as string;
      const past = (await ask(overdue)).json().id as string;
      await db.pool.query("UPDATE friend_requests SET expires_at = now() - interval '1 second' WHERE id = $1", [past]);
      const sweep = async () => {
        const client = await db.pool.connect();
        await client.query("BEGIN");
        await expireRequests(client, Object.assign(() => undefined, { required: () => undefined }), null as never);
        await later(round % 4);
        await client.query("COMMIT");
        client.release();
      };
      const ending = async () => {
        await later(round % 6);
        if (end === "closing") return (await register(phone)).statusCode;
        return Math.max(...await Promise.all([asker, canceller, overdue].map(async (person) =>
          (await send(old, "/v1/blocks", { accountId: person.accountId })).statusCode)));
      };
      const [ended, asked, cancelled] = await Promise.all([ending(), later(round % 5).then(() => ask(asker)),
        later(round % 7).then(() => send(canceller, `/v1/friend-requests/${open}/actions`, { requestId: open, action: "cancel" })), sweep()]);
      if (end === "block") expect(ended).toBe(204);
      // A request that arrived first makes no use of the account that received it, so the closing never asks.
      else expect(ended).toBe(201);
      replies[end]!.add(`ask ${asked.statusCode} ${asked.statusCode === 201 ? "" : asked.body}`);
      replies[end]!.add(`cancel ${cancelled.statusCode} ${cancelled.statusCode === 200 ? "" : cancelled.body}`);
      const { rows } = await db.pool.query<{ id: string; status: string }>("SELECT id, status FROM friend_requests WHERE recipient = $1", [old.accountId]);
      expect(rows.filter((row) => row.status === "pending"), `${end} ${round}`).toEqual([]);
      expect(rows.find((row) => row.id === past)!.status).toBe("expired");
      expect(rows.find((row) => row.id === open)!.status).toBe(cancelled.statusCode === 200 ? "cancelled" : "declined");
    }
    console.log("K1", JSON.stringify({ closing: [...replies.closing!].sort(), block: [...replies.block!].sort() }));
  }, 60_000);
});
