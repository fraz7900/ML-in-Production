// F-T-030-1921 (from ship/reports/review-artifacts/T-030/pr172-opus-1921-revoked-rise.test.ts):
// The producer's verdict of a mutual rise (F-T-030-1302) must be read AFTER the offer's facts. If it runs before, a friend's
// v3 OFF (or the viewer's own OFF) takes only shared pair keys and commits between the two: the verdict says "still mutual",
// the offer says mutual=false, and the viewer gets an unsolicited frame that announces the revocation. On main (b37e3d0) the
// mint came first, so a revoked rise was either dropped or still carried mutual=true.
// Real Postgres and WebSockets (requires compose; YAARIAN_DB_TESTS=0 skips).
import { randomUUID } from "node:crypto";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import * as database from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const until = async (what: string, condition: () => boolean | Promise<boolean>, ms = 6_000) => {
  for (const start = Date.now(); !await condition(); await new Promise(resolve => setTimeout(resolve, 10))) {
    if (Date.now() - start > ms) throw new Error(`timed out: ${what}`);
  }
};
interface Frame { type: string; offer?: { mine: boolean; mutual: boolean } }

describe.skipIf(skipDbTests)("F-T-030-1921 a revoked rise never reaches a v3 socket", { timeout: 40_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let counter = 0;
  const sockets: WebSocket[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
    port = await startServer(app, 0);
  }, 20_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    for (const socket of sockets) socket.close();
    for (const client of app?.websocketServer.clients ?? []) client.terminate();
    await app?.close();
    await suite?.close();
  }, 20_000);

  const user = async () => RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts", payload: {
    installId: randomUUID(), handle: `rr_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json());
  const put = (id: string, who: RegisterResponse, enabled: boolean, writer: string, writeSeq: number) => app.inject({ method: "PUT",
    url: `/v3/friendships/${id}/call-consent`, headers: { authorization: `Bearer ${who.sessionToken}` },
    payload: { friendshipId: id, enabled, writer, op: randomUUID(), writeSeq, base: 0, era: 1 } });
  const isOn = async (id: string, who: RegisterResponse) => (await suite.pool.query(
    "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, who.accountId])).rowCount === 1;

  async function schedule(revoker: "friend" | "viewer" | "nobody") {
    const [v, f] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1)) as [RegisterResponse, RegisterResponse];
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())",
      [id, v.accountId, f.accountId]);
    const writers = new Map([[v, randomUUID()], [f, randomUUID()]]);
    expect((await put(id, v, true, writers.get(v)!, 1)).statusCode).toBe(200);
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v3", v.sessionToken]);
    sockets.push(socket);
    const frames: Frame[] = [];
    socket.addEventListener("message", event => frames.push(JSON.parse(String(event.data)) as Frame));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });

    // Pause: the rise's authorization read (consent/notice.ts readNotice), only after the socket's session lock, i.e. in the
    // dispatcher and not in the notice job itself (the job's own read comes before any event is dispatched).
    const original = database.one;
    let armed = false;
    let paused = false;
    let release!: () => void;
    const resume = new Promise<void>(resolve => { release = resolve; });
    const hook = vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      const row = await original(db, sql, args);
      if (sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) armed = true;
      else if (armed && !paused && sql.includes("n.announced_a::text") && args?.[0] === id) { paused = true; await resume; }
      return row as never;
    });
    try {
      expect((await put(id, f, true, writers.get(f)!, 1)).statusCode).toBe(200);
      await until("the dispatcher paused after the verdict's read", () => paused);
      const before = frames.filter(frame => frame.type === "consent.updated").length;
      const who = revoker === "friend" ? f : v;
      const off = revoker === "nobody" ? undefined : put(id, who, false, writers.get(who)!, 2);
      if (off) await until("the OFF committed while the dispatcher is paused", async () => !await isOn(id, who));
      release();
      // Events of one account are delivered in order: this settings event proves the rise was sent or dropped. It comes before
      // the OFF's own echo (held to t+2 s), so the viewer's own echo is not mistaken for the rise.
      expect((await app.inject({ method: "PUT", url: "/v1/me/call-settings", headers: { authorization: `Bearer ${v.sessionToken}` },
        payload: { receiveCalls: false, quietHours: { startUtcMinute: 1, endUtcMinute: 1439 } } })).statusCode).toBe(200);
      await until("the fence event", () => frames.some(frame => frame.type === "call_settings.updated"));
      const rises = frames.slice(0, frames.findIndex(frame => frame.type === "call_settings.updated"))
        .filter(frame => frame.type === "consent.updated").slice(before).map(({ offer }) => ({ mine: offer!.mine, mutual: offer!.mutual }));
      if (off) expect((await off).statusCode).toBe(200);
      return rises;
    } finally {
      release();
      hook.mockRestore();
    }
  }

  it("control: an unrevoked rise arrives once with mutual=true", async () => {
    expect(await schedule("nobody")).toEqual([{ mine: true, mutual: true }]);
  });
  it("a friend's OFF between the verdict and the facts never sends a mutual=false frame", async () => {
    expect((await schedule("friend")).filter(frame => !frame.mutual)).toEqual([]);
  });
  it("the viewer's own OFF in that gap never leaves an unsolicited frame that exists only because the friend is ON", async () => {
    expect((await schedule("viewer")).filter(frame => !frame.mutual)).toEqual([]);
  });
});
