// PR #164 (T-029 S5b) Opus round-1 probes. Copy to services/backend/src/ of the head or of main 1ba22e1; the friendship check that the
// consent routes call is detected from the source, so the same schedules run on both. Each probe prints a PROBE line.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { CallConsentOffer, RegisterResponse } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { warmEligibleFriendships } from "./consent/routes.js";
import { Delivery } from "./delivery.js";
import * as friends from "./friends.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const routes = readFileSync(new URL("./consent/routes.ts", import.meta.url), "utf8");
const CHECK = /\bactiveFriendship\(db, id, me\)/.test(routes) ? "activeFriendship" as const : "keyedActiveFriendship" as const;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function latch() { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; }

describe.skipIf(skipDbTests)("PR164 opus probes", { timeout: 30_000 }, () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let n = 0;
  beforeAll(async () => { db = await isolatedDatabase(); app = buildApp({ ...db }); port = await startServer(app, 0); }, 20_000);
  afterEach(() => { vi.restoreAllMocks(); for (const socket of app.websocketServer.clients) socket.terminate(); });
  afterAll(async () => { await app?.close(); await db?.close(); }, 20_000);

  const send = (method: "GET" | "PUT" | "POST", url: string, who?: RegisterResponse, payload?: object) => app.inject({ method, url,
    ...(who && { headers: { authorization: `Bearer ${who.sessionToken}` } }), ...(payload && { payload }) });
  const path = (id: string) => `/v2/friendships/${id}/call-consent`;
  const get = async (who: RegisterResponse, id: string) => CallConsentOffer.parse((await send("GET", path(id), who)).json());
  const put = (who: RegisterResponse, id: string, enabled: boolean) => send("PUT", path(id), who, { friendshipId: id, enabled });
  const confirm = (who: RegisterResponse, id: string, receipt: string) => send("POST", `${path(id)}/confirm`, who, { receipt });
  const user = async () => RegisterResponse.parse((await send("POST", "/v1/accounts", undefined, { installId: randomUUID(),
    handle: `probe_${++n}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true })).json());
  async function pair(warm: boolean) {
    const [v, f] = [await user(), await user()];
    const requestId = (await send("POST", "/v1/friend-requests", v, { to: f.accountId, introPromptId: "new_here" })).json<{ id: string }>().id;
    await send("POST", `/v1/friend-requests/${requestId}/actions`, f, { requestId, action: "accept" });
    const id = (await db.pool.query<{ id: string }>("SELECT id FROM friendships WHERE $1 IN (account_a, account_b)", [v.accountId])).rows[0]!.id;
    if (warm) await db.pool.query("UPDATE friendships SET warmed_up_at = now() WHERE id = $1", [id]);
    return { v, f, id };
  }
  async function socket(who: RegisterResponse, version: 1 | 2) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [`yaarian.v${version}`, who.sessionToken]);
    const frames: Array<{ type: string; offer?: CallConsentOffer }> = [];
    const state = { closed: false };
    ws.addEventListener("message", (event) => frames.push(JSON.parse(String(event.data))));
    ws.addEventListener("close", () => { state.closed = true; });
    await new Promise<void>((resolve) => ws.addEventListener("open", () => resolve(), { once: true }));
    return { frames, state };
  }
  // Parks the first friendship check of `who` on `id` right AFTER its read, inside its transaction.
  function parkAfterRead(id: string, who: RegisterResponse) {
    const [entered, release] = [latch(), latch()];
    const original = friends[CHECK];
    let used = false;
    vi.spyOn(friends, CHECK).mockImplementation(async (...args) => {
      const row = await original(...args);
      if (used || args[1] !== id || args[2] !== who.accountId) return row;
      used = true;
      entered.resolve();
      await release.promise;
      return row;
    });
    return { entered: entered.promise, release: release.resolve };
  }

  it("A: a confirm racing the mutual dispatch: an offer sent after that confirm committed is confirmable", async () => {
    const { v, f, id } = await pair(true);
    await put(v, id, true);
    const mine = await get(v, id);
    const stream = await socket(v, 2);
    await sleep(200);
    const gate = parkAfterRead(id, v);
    await put(f, id, true);
    await gate.entered;
    let done = false;
    const racing = confirm(v, id, mine.receipt).finally(() => { done = true; });
    await sleep(800);
    const committedFirst = done;
    gate.release();
    const racingStatus = (await racing).statusCode;
    await expect.poll(() => stream.frames.filter((frame) => frame.offer?.mutual).length, { timeout: 4_000 }).toBe(1);
    const status = (await confirm(v, id, stream.frames.find((frame) => frame.offer?.mutual)!.offer!.receipt)).statusCode;
    const recovery = (await confirm(v, id, (await get(v, id)).receipt)).statusCode;
    console.log(`PROBE A ${CHECK}: confirm committed before the send=${committedFirst} (${racingStatus}); delivered receipt confirms ${status}; after GET ${recovery}`);
    if (committedFirst) expect(status).toBe(200);
  });

  it("B: a confirm racing a GET: an offer read before and returned after that confirm is confirmable", async () => {
    const { v, id } = await pair(true);
    const mine = await get(v, id);
    const gate = parkAfterRead(id, v);
    const reading = get(v, id);
    await gate.entered;
    let done = false;
    const racing = confirm(v, id, mine.receipt).finally(() => { done = true; });
    await sleep(800);
    const committedFirst = done;
    gate.release();
    await racing;
    const status = (await confirm(v, id, (await reading).receipt)).statusCode;
    console.log(`PROBE B ${CHECK}: confirm committed before the GET ended=${committedFirst}; returned receipt confirms ${status}`);
    if (committedFirst) expect(status).toBe(200);
  });

  it("C: two GETs and two sweeps on one warm-up edge: one warm event per account", async () => {
    const { v, f, id } = await pair(false);
    for (const who of [v, f]) for (let k = 0; k < 5; k++) {
      await db.pool.query("INSERT INTO messages VALUES ($1,$2,$3,$4,now())", [`msg_${randomUUID()}`, id, who.accountId, "hi"]);
    }
    const events: string[] = [];
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async (accounts, body) => {
      if (body.type === "consent.updated" && body.state.friendshipId === id) events.push(...accounts);
    });
    const services = { pool: db.pool, config: db.config, delivery: new Delivery(undefined) } as unknown as Services;
    const blocker = await db.pool.connect();
    await blocker.query("BEGIN");
    await blocker.query("LOCK TABLE friendships IN SHARE MODE");
    const all = [send("GET", path(id), v), send("GET", path(id), f), warmEligibleFriendships(services), warmEligibleFriendships(services)];
    await sleep(800);
    await blocker.query("ROLLBACK");
    blocker.release();
    await Promise.all(all);
    await sleep(300);
    console.log(`PROBE C ${CHECK}: warm events=${events.length}, distinct accounts=${new Set(events).size}`);
    expect(events.sort()).toEqual([v.accountId, f.accountId].sort());
  });

  it("D: lost race and sequential replay give the same status and body, whatever the friend's private toggle", async () => {
    const seen: string[] = [];
    for (const friendOn of [false, true]) {
      const { v, f, id } = await pair(true);
      if (friendOn) await put(f, id, true); // V stays OFF, so mutual is false and F's toggle is private
      const { receipt } = await get(v, id);
      const blocker = await db.pool.connect();
      await blocker.query("BEGIN");
      await blocker.query("LOCK TABLE friendships IN SHARE MODE");
      const both = [confirm(v, id, receipt), confirm(v, id, receipt), confirm(v, id, receipt)];
      await sleep(600);
      await blocker.query("ROLLBACK");
      blocker.release();
      const race = (await Promise.all(both)).map((reply) => `${reply.statusCode} ${reply.body}`).sort();
      const replay = await confirm(v, id, receipt);
      seen.push(JSON.stringify([...race, `${replay.statusCode} ${replay.body}`]));
      const { rows } = await db.pool.query<{ g: string }>("SELECT (consent_generation_a + consent_generation_b)::text AS g FROM friendships WHERE id = $1", [id]);
      expect(rows[0]!.g).toBe("1");
    }
    console.log(`PROBE D ${CHECK}: ${seen[0]}`);
    expect(seen[0]).toBe(seen[1]);
    const [ok, lost, lost2, replay] = JSON.parse(seen[0]!) as string[];
    expect(ok).toMatch(/^200/);
    expect([lost, lost2]).toEqual([replay, replay]);
  });

  it.each([1, 2] as const)("E: v%i socket: V's own echo while P(V, F) is held exclusively past the 3 s socket budget", async (version) => {
    const { v, f, id } = await pair(true);
    const stream = await socket(v, version);
    await sleep(200);
    const [entered, release] = [latch(), latch()];
    const original = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, ...args) {
      entered.resolve(); await release.promise; return original.apply(this, args);
    });
    await put(v, id, true);
    await entered.promise;
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)", [[v.accountId, f.accountId]]);
    release.resolve();
    await sleep(3_800);
    console.log(`PROBE E ${CHECK} v${version}: frames=${stream.frames.length} closed=${stream.state.closed}`);
    await holder.query("ROLLBACK");
    holder.release();
    if (version === 1) expect(stream.state.closed).toBe(false);
  });
});
