// PR #172 round 2 (Opus): every producer x every await of the v3 dispatcher x every one- or two-write change.
// Copy into services/backend/src and run with YAARIAN_DB_TESTS=1. R2_OUT=<file> saves the observed frames, so the same file can be run
// on main (b37e3d0; also set R2_MAIN=1) and on the PR head and the two results compared. The assertions are only the rule "revoking is silent":
//   notice rise : never a frame with mutual=false (the friend's or the viewer's change would be announced)
//   legacy rise : the same, except the known two-write flap F-T-030-1941 (reported, not asserted)
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { newOpaqueId, OrderedConsentReply, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { openReceipt } from "./consent/receipts.js";
import * as database from "./db.js";
import { Delivery } from "./delivery.js";
import { RateLimiter } from "./limits.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type Producer = "notice" | "legacy-rise" | "echo" | "echo-friend-off" | "warm-edge";
type Point = "queued" | "pre-session" | "post-session" | "post-facts" | "post-verdict";
type Change = "none" | "friend-off" | "friend-off-on" | "viewer-off" | "viewer-off-on" | "confirm" | "friend-on" | "straddle-friend" | "straddle-viewer";
interface Raw { type: string; offer?: { mine: boolean; mutual: boolean; warmedUp: boolean; ownVersion: number; receipt: string } }
const POINTS: Point[] = ["pre-session", "post-session", "post-facts", "post-verdict"];
const CHANGES: Change[] = ["none", "friend-off", "friend-off-on", "viewer-off", "viewer-off-on", "confirm"];
const VERDICT: Record<Producer, string> = { notice: "n.announced_a::text", "legacy-rise": "AS theirs", echo: "FROM blocks", "echo-friend-off": "FROM blocks", "warm-edge": "FROM blocks" };
const observed: Record<string, unknown> = {};

const until = async (what: string, condition: () => boolean | Promise<boolean>, ms = 8_000) => {
  for (const start = Date.now(); !await condition(); await new Promise(resolve => setTimeout(resolve, 5))) {
    if (Date.now() - start > ms) throw new Error(`timed out: ${what}`);
  }
};

describe.skipIf(skipDbTests)("PR172 r2 schedules", { timeout: 40_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let counter = 0;
  const sockets: WebSocket[] = [];
  const settling: Array<Promise<unknown>> = [];
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined); // more than 100 accounts a minute
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true, warmup: { minMessagesEach: 1, minAgeHours: 0 } } });
    port = await startServer(app, 0);
  }, 20_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    if (process.env.R2_OUT) writeFileSync(process.env.R2_OUT, `${JSON.stringify(observed, null, 1)}\n`);
    await Promise.allSettled(settling);
    for (const socket of sockets) socket.close();
    for (const client of app?.websocketServer.clients ?? []) client.terminate();
    await app?.close();
    await suite?.close();
  }, 20_000);

  const user = async () => RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts", payload: {
    installId: randomUUID(), handle: `o2_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json());
  const auth = (who: RegisterResponse) => ({ authorization: `Bearer ${who.sessionToken}` });
  const legacyPut = (id: string, who: RegisterResponse, enabled: boolean) => app.inject({ method: "PUT",
    url: `/v2/friendships/${id}/call-consent`, headers: auth(who), payload: { friendshipId: id, enabled } });
  const isOn = async (id: string, who: RegisterResponse) => (await suite.pool.query(
    "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, who.accountId])).rowCount === 1;

  async function run(producer: Producer, point: Point, change: Change) {
    const [v, f] = [await user(), await user()].sort((x, y) => (x.accountId < y.accountId ? -1 : 1)) as [RegisterResponse, RegisterResponse];
    const id = newOpaqueId("fshp");
    await suite.pool.query(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), ${producer === "warm-edge" ? "NULL" : "now()"})`,
      [id, v.accountId, f.accountId]);
    if (producer === "warm-edge") for (const who of [v, f]) {
      await suite.pool.query("INSERT INTO messages VALUES ($1, $2, $3, 'hi', now())", [`msg_${randomUUID()}`, id, who.accountId]);
    }
    const seq = new Map([[v, 0], [f, 0]]);
    const writer = new Map([[v, randomUUID()], [f, randomUUID()]]);
    // Starts the write and returns when it has committed; the reply itself is held to t+2 s.
    const v3 = async (who: RegisterResponse, enabled: boolean) => {
      const next = seq.get(who)! + 1;
      seq.set(who, next);
      const reply = app.inject({ method: "PUT", url: `/v3/friendships/${id}/call-consent`, headers: auth(who),
        payload: { friendshipId: id, enabled, writer: writer.get(who)!, op: randomUUID(), writeSeq: next, base: 0, era: 1 } });
      settling.push(reply);
      return reply;
    };
    // One direct statement with the row changes of a v3 ON (toggle, own_version, write_stamp): no held reply or echo (t+2 s) of its own,
    // so set-up and the second write of an OFF-then-ON neither add frames nor spend the 3 s budget of the paused socket.
    const onAgain = (who: RegisterResponse) => suite.pool.query(`WITH own AS (UPDATE consent_owners SET own_version = own_version + 1,
      write_stamp = write_stamp + 1 WHERE friendship_id = $1 AND account_id = $2) INSERT INTO consents VALUES ($1, $2)`, [id, who.accountId]);
    app.notice.pause();
    // Set-up toggles are seeded directly, so no set-up echo (held to t+2 s) can reach the socket.
    await onAgain(v);
    if (producer === "echo" || producer === "warm-edge") await onAgain(f);
    const receipt = change !== "confirm" ? "" : OrderedConsentReply.parse((await app.inject({ method: "GET", url: `/v3/friendships/${id}/call-consent`,
      headers: { ...auth(v), "consent-writer": randomUUID() } })).json()).offer.receipt;
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v3", v.sessionToken]);
    sockets.push(socket);
    const frames: Raw[] = [];
    socket.addEventListener("message", event => frames.push(JSON.parse(String(event.data)) as Raw));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });
    // Let the pair's notice job, if the producer is not it, stay paused: nothing else may produce a frame here.
    const gate = () => { let open!: () => void; const wait = new Promise<void>(resolve => { open = resolve; }); return { open, wait, reached: false }; };
    const first = gate();
    const second = gate();
    const straddle = change === "straddle-friend" || change === "straddle-viewer";
    const dispatchers = new WeakSet<object>();
    let factsRead = false;
    const original = database.one;
    const hold = async (at: Point) => {
      if (at === point && !first.reached) { first.reached = true; await first.wait; }
      else if (straddle && at === (process.env.R2_MAIN ? "pre-session" : "post-facts") && first.reached && !second.reached) { second.reached = true; await second.wait; }
    };
    const hook = vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      const session = sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE");
      if (session) await hold("pre-session");
      const row = await original(db, sql, args);
      if (session) { dispatchers.add(db); await hold("post-session"); }
      else if (dispatchers.has(db) && args?.[0] === id) {
        if (sql.includes("own_version::text, generation::text")) { factsRead = true; await hold("post-facts"); }
        else if (sql.includes(VERDICT[producer]) && (factsRead || process.env.R2_MAIN)) await hold("post-verdict");
      }
      return row as never;
    });
    // "queued": the event exists but its dispatcher has not started (no key, no fact read yet).
    const event = Delivery.prototype.event;
    const queued = vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, ...args) {
      if (args[0].includes(v.accountId) && args[1].type === "consent.updated") await hold("queued");
      return event.apply(this, args);
    });
    try {
      if (producer === "notice") { void v3(f, true); await until("f on", () => isOn(id, f)); }
      else if (producer === "legacy-rise") expect((await legacyPut(id, f, true)).statusCode).toBe(200);
      else if (producer === "warm-edge") {
        expect((await app.inject({ method: "GET", url: `/v2/friendships/${id}/call-consent`, headers: auth(f) })).statusCode).toBe(200);
      } else expect((await legacyPut(id, v, true)).statusCode).toBe(200);
      if (producer === "notice") app.notice.resume();
      await until(`reached ${producer} ${point}`, () => first.reached);
      const who = change.includes("friend") ? f : v;
      if (change === "friend-on") void v3(f, true), await until("f on", () => isOn(id, f));
      else if (change === "confirm") {
        const confirm = app.inject({ method: "POST", url: `/v3/friendships/${id}/call-consent/confirm`, headers: auth(v), payload: { receipt } });
        settling.push(confirm);
        await until("confirm committed", async () => (await suite.pool.query(
          "SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 AND generation = 1", [id, v.accountId])).rowCount === 1);
      } else if (change !== "none") {
        void v3(who, false); await until("off", async () => !await isOn(id, who));
        if (straddle) { first.open(); await until("reached post-facts", () => second.reached); }
        if (change.endsWith("off-on") || straddle) await onAgain(who);
      }
      app.notice.pause(); // a rise caused by the change itself is another event; only the paused one is measured
      first.open();
      second.open();
      const minute = 1 + (++counter % 1000);
      expect((await app.inject({ method: "PUT", url: "/v1/me/call-settings", headers: auth(v),
        payload: { receiveCalls: false, quietHours: { startUtcMinute: minute, endUtcMinute: 1439 } } })).statusCode).toBe(200);
      await until("fence", () => frames.some(frame => frame.type === "call_settings.updated"));
      const sent = frames.slice(0, frames.findIndex(frame => frame.type === "call_settings.updated")).filter(frame => frame.type === "consent.updated")
        .map(({ offer }) => ({ mine: offer!.mine, mutual: offer!.mutual, warm: offer!.warmedUp, own: offer!.ownVersion,
          gen: openReceipt(offer!.receipt, v.accountId, id, 1)!.generation }));
      observed[`${producer} | ${point} | ${change}`] = sent.map(one => `${one.mine ? "M" : "-"}${one.mutual ? "U" : "-"}${one.warm ? "W" : "-"} own=${one.own} gen=${one.gen}`).join(" ; ") || "dropped";
      return sent;
    } finally {
      first.open();
      second.open();
      hook.mockRestore();
      queued.mockRestore();
      socket.close();
    }
  }

  const points = process.env.R2_MAIN ? POINTS.filter(point => point !== "post-facts") : POINTS;
  for (const producer of ["notice", "legacy-rise", "echo", "warm-edge"] as const) for (const point of points) for (const change of CHANGES) {
    it(`${producer} | ${point} | ${change}`, async () => {
      const sent = await run(producer, point, change);
      if (producer === "notice" || producer === "legacy-rise") expect(sent.filter(frame => !frame.mutual)).toEqual([]);
      if (change === "none") expect(sent).toHaveLength(1);
    });
  }
  for (const point of points) it(`echo-friend-off | ${point} | friend-on`, async () => { await run("echo-friend-off", point, "friend-on"); });
  for (const producer of ["echo", "warm-edge"] as const) it(`${producer} | queued | friend-off`, async () => { await run(producer, "queued", "friend-off"); });
  for (const change of ["straddle-friend", "straddle-viewer"] as const) {
    it(`notice | OFF before the facts, ON between the facts and the verdict | ${change}`, async () => {
      expect(await run("notice", "queued", change)).toEqual([]);
    });
    it(`legacy-rise (F-T-030-1941, reported only) | ${change}`, async () => { await run("legacy-rise", "queued", change); });
  }
});
