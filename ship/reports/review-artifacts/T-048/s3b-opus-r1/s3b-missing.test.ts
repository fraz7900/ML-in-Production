// Reviewer (Opus, T-048 S3b round 1): two tests replace.test.ts lacks. Green on the real code.
import { createHash, randomUUID } from "node:crypto";

import { RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { Delivery, type Deliver } from "../delivery.js";
import { endRequestsOf, expireRequests } from "../friends.js";
import { isolatedDatabase } from "../test-db.js";
import { registrar } from "./replace.js";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
let handles = 0;
const handle = () => `pf_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;

describe("reviewer S3b, missing tests", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  beforeAll(async () => { db = await isolatedDatabase(); app = buildApp({ ...db }); });
  afterAll(async () => { await app?.close(); await db?.close(); });
  const create = async (phone: string = randomUUID()) => RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts",
    payload: { installId: phone, handle: handle(), clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json());

  it("T1 the wait for a slot ends with the registration's own time", async () => {
    const phones = [randomUUID(), randomUUID(), randomUUID()];
    for (const phone of phones) await create(phone);
    const run = registrar(db.pool, new Delivery(undefined, () => undefined), "s".repeat(32));
    const input = (phone: string) => ({ installHash: sha256(phone), handle: handle(), clientVersion: "1.0.0", termsVersion: "2026-12-16", closeAccount: undefined });
    const { signal } = new AbortController();
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT pg_advisory_xact_lock(0, 0)");
    const busy = phones.slice(0, 2).map((phone) => run(input(phone), signal, 2_500));
    await new Promise((r) => setTimeout(r, 200));
    const started = Date.now();
    const third = run(input(phones[2]!), signal, 300).then(() => "created", (error: { code: string }) => error.code);
    const answer = await Promise.race([third, new Promise((r) => setTimeout(() => r("still waiting"), 1_000))]);
    const took = Date.now() - started;
    await holder.query("COMMIT");
    holder.release();
    await Promise.all(busy);
    await third;
    expect(answer).toBe("internal");
    expect(took).toBeLessThan(600);
  });

  it("T2 a request that the sweep has just let run out is not ended, or announced, a second time", async () => {
    const [mine, one, two] = [await create(), await create(), await create()];
    for (const from of [one, two]) {
      const reply = await app.inject({ method: "POST", url: "/v1/friend-requests", payload: { to: mine.accountId, introPromptId: "new_here" },
        headers: { authorization: `Bearer ${from.sessionToken}` } });
      expect(reply.statusCode).toBe(201);
    }
    await db.pool.query("UPDATE friend_requests SET expires_at = now() - interval '1 second' WHERE sender = $1", [one.accountId]);
    const told: string[][] = [];
    const deliver: Deliver = Object.assign((accounts: string[]) => { told.push(accounts); }, { required: () => undefined });
    const unsent: Deliver = Object.assign(() => undefined, { required: () => undefined });
    const [sweep, closing] = [await db.pool.connect(), await db.pool.connect()];
    await sweep.query("BEGIN");
    await expireRequests(sweep, unsent, null as never);
    await closing.query("BEGIN");
    const ending = endRequestsOf(closing, deliver, null as never, mine.accountId);
    await new Promise((r) => setTimeout(r, 200));
    await sweep.query("COMMIT");
    await ending;
    await closing.query("COMMIT");
    sweep.release();
    closing.release();
    expect(told).toEqual([[two.accountId, mine.accountId]]);
  });
});
