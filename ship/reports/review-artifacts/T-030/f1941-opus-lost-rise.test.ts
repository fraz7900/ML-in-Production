// Review of F-T-030-1941: after the legacy rise is dropped by a flap, does the recipient still learn that the pair is mutual?
// Copy into services/backend/src and run with YAARIAN_DB_TESTS=1. The notice job runs normally.
// LOST_OUT=<file> appends the frames and the pushes that were allowed.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { Delivery, type Push } from "./delivery.js";
import { RateLimiter } from "./limits.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 8_000) => {
  for (const t = Date.now(); !await ok(); await new Promise(r => setTimeout(r, 5))) {
    if (Date.now() - t > ms) throw new Error(`timed out: ${what}`);
  }
};
type Row = { mine: boolean; mutual: boolean };

describe.skipIf(skipDbTests)("F-T-030-1941 lost rises", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let n = 0;
  let holdPush: Promise<void> | undefined;
  const sent: string[] = [];
  const sockets: WebSocket[] = [];
  const push: Push = {
    async standard(account, payload, _signal, canSend) {
      await holdPush;
      if (await canSend()) sent.push(`${payload.kind}:${account}`);
    },
    async voip() {},
  };

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, push, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
    port = await startServer(app, 0);
  }, 20_000);
  afterAll(async () => {
    for (const s of sockets) s.close();
    await app?.close();
    await suite?.close();
  }, 20_000);

  const user = async () => RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts", payload: {
    installId: randomUUID(), handle: `ls_${++n}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
  } })).json());
  const auth = (w: RegisterResponse) => ({ authorization: `Bearer ${w.sessionToken}` });
  const legacy = (id: string, w: RegisterResponse, enabled: boolean) => app.inject({
    method: "PUT", url: `/v2/friendships/${id}/call-consent`, headers: auth(w), payload: { friendshipId: id, enabled } });

  async function world(protocol: string) {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1)) as [RegisterResponse, RegisterResponse];
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1,$2,$3,now(),now())",
      [id, a.accountId, b.accountId]);
    expect((await legacy(id, a, true)).statusCode).toBe(200);
    await app.notice.drain();
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [protocol, a.sessionToken]);
    sockets.push(socket);
    const frames: Array<{ type: string; offer?: Row; state?: Row }> = [];
    socket.addEventListener("message", e => { frames.push(JSON.parse(String(e.data))); });
    await new Promise<void>((ok, no) => {
      socket.addEventListener("open", () => ok());
      socket.addEventListener("error", () => no(new Error("upgrade")));
    });
    const seq = new Map([[a, 0], [b, 0]]);
    const writer = new Map([[a, randomUUID()], [b, randomUUID()]]);
    const v3 = (w: RegisterResponse, enabled: boolean) => {
      seq.set(w, seq.get(w)! + 1);
      return app.inject({ method: "PUT", url: `/v3/friendships/${id}/call-consent`, headers: auth(w),
        payload: { friendshipId: id, enabled, writer: writer.get(w)!, op: randomUUID(), writeSeq: seq.get(w)!, base: 0, era: 1 } });
    };
    const rises = () => frames.filter(f => f.type === "consent.updated").map(f => {
      const s = (f.offer ?? f.state)!;
      return `${s.mine}/${s.mutual}`;
    });
    return { id, v: a, f: b, v3, frames, rises };
  }
  const record = (name: string, value: unknown) => {
    if (process.env.LOST_OUT) appendFileSync(process.env.LOST_OUT, `${name} ${JSON.stringify(value)}\n`);
  };

  for (const protocol of ["yaarian.v1", "yaarian.v2", "yaarian.v3"]) {
    for (const flap of ["friend-v3", "viewer-v3", "friend-legacy", "viewer-legacy", "friend-v3-off-legacy-on"]) {
      it(`${protocol} ${flap}: the recipient still learns the pair is mutual`, async () => {
        const w = await world(protocol);
        let open!: () => void;
        let reached = false;
        const wait = new Promise<void>(r => { open = r; });
        holdPush = wait;
        const event = Delivery.prototype.event;
        const spy = vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, ...args) {
          if (!reached && args[0].includes(w.v.accountId) && args[1].type === "consent.updated") {
            reached = true;
            await wait;
          }
          return event.apply(this, args);
        });
        const pushed = sent.length;
        try {
          expect((await legacy(w.id, w.f, true)).statusCode).toBe(200);
          await until("dispatch parked", () => reached);
          const who = flap.startsWith("friend") ? w.f : w.v;
          const on = async () => (await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2",
            [w.id, who.accountId])).rowCount === 1;
          const off = flap === "friend-legacy" || flap === "viewer-legacy" ? legacy(w.id, who, false) : w.v3(who, false);
          off.then(() => undefined, () => undefined);
          await until("OFF", async () => !await on());
          const back = flap.endsWith("-v3") ? w.v3(who, true) : legacy(w.id, who, true);
          back.then(() => undefined, () => undefined);
          await until("ON", on);
          open();
          expect([(await off).statusCode, (await back).statusCode]).toEqual([200, 200]);
          await new Promise(r => setTimeout(r, 60));
          await app.notice.drain();
          const minute = 1 + (++n % 1000);
          await app.inject({ method: "PUT", url: "/v1/me/call-settings", headers: auth(w.v),
            payload: { receiveCalls: false, quietHours: { startUtcMinute: minute, endUtcMinute: 1439 } } });
          await until("fence", () => w.frames.some(x => x.type === "call_settings.updated"));
          const pushes = sent.slice(pushed).filter(p => p === `consent.mutual:${w.v.accountId}`).length;
          record(`${protocol} ${flap}`, { frames: w.rises(), pushes });
          expect(w.rises()).not.toContain("true/false");
          expect(w.rises().at(-1)).toBe("true/true");
        } finally {
          open();
          holdPush = undefined;
          spy.mockRestore();
        }
      });
    }
  }

  it("baseline: friend ON first, then the viewer's plain v3 ON (no legacy rise involved)", async () => {
    const w = await world("yaarian.v2");
    expect((await legacy(w.id, w.v, false)).statusCode).toBe(200);
    expect((await legacy(w.id, w.f, true)).statusCode).toBe(200);
    await app.notice.drain();
    await new Promise(r => setTimeout(r, 200));
    const [frames, pushed] = [w.rises().length, sent.length];
    expect((await w.v3(w.v, true)).statusCode).toBe(200);
    await new Promise(r => setTimeout(r, 200));
    await app.notice.drain();
    await new Promise(r => setTimeout(r, 200));
    record("baseline viewer plain v3 ON, v2 socket", { frames: w.rises().slice(frames),
      pushes: sent.slice(pushed).filter(p => p.endsWith(w.v.accountId)).length });
  });

  for (const table of ["pair_notice", "consent_owners"]) {
    it(`missing ${table} row: the legacy PUT still answers 200`, async () => {
      const w = await world("yaarian.v2");
      if (table === "pair_notice") await suite.pool.query("DELETE FROM pair_notice WHERE friendship_id = $1", [w.id]);
      else await suite.pool.query("DELETE FROM consent_owners WHERE friendship_id = $1 AND account_id = $2", [w.id, w.v.accountId]);
      const pushed = sent.length;
      const reply = await legacy(w.id, w.f, true);
      await new Promise(r => setTimeout(r, 300));
      record(`missing ${table}`, { status: reply.statusCode, frames: w.rises(),
        pushes: sent.slice(pushed).filter(p => p.endsWith(w.v.accountId)).length });
      expect(reply.statusCode).toBe(200);
    });
  }
});
