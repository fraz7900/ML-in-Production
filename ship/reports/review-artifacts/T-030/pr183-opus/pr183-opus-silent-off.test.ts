// PR #183 review probe: a friend's single OFF (legacy or v3) while the legacy rise and its push wait for dispatch. The recipient
// must get no consent event and no push at all, also after the notice job has run. Copy into services/backend/src to run.
import { randomUUID } from "node:crypto";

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

describe.skipIf(skipDbTests)("PR #183 silent OFF", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let n = 0;
  let hold: Promise<void> | undefined;
  const checked: Array<{ account: string; allowed: boolean }> = [];
  const sockets: WebSocket[] = [];
  const push: Push = {
    async standard(account, _payload, _signal, canSend) {
      await hold;
      checked.push({ account, allowed: await canSend() });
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
    vi.restoreAllMocks();
    for (const s of sockets) s.close();
    await app?.close();
    await suite?.close();
  }, 20_000);

  const user = async () => RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts", payload: {
    installId: randomUUID(), handle: `so_${++n}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
  } })).json());
  const auth = (w: RegisterResponse) => ({ authorization: `Bearer ${w.sessionToken}` });
  const legacy = (id: string, w: RegisterResponse, enabled: boolean) => app.inject({
    method: "PUT", url: `/v2/friendships/${id}/call-consent`, headers: auth(w), payload: { friendshipId: id, enabled } });
  const v3Off = (id: string, w: RegisterResponse) => app.inject({
    method: "PUT", url: `/v3/friendships/${id}/call-consent`, headers: auth(w),
    payload: { friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 } });

  for (const protocol of ["yaarian.v1", "yaarian.v2", "yaarian.v3"]) {
    for (const how of ["none", "legacy", "v3"] as const) {
      it(`${protocol} friend OFF (${how}) before dispatch`, async () => {
        const [v, f] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1)) as [RegisterResponse, RegisterResponse];
        const id = newOpaqueId("fshp");
        await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1,$2,$3,now(),now())",
          [id, v.accountId, f.accountId]);
        expect((await legacy(id, v, true)).statusCode).toBe(200);
        await app.notice.drain();
        const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [protocol, v.sessionToken]);
        sockets.push(socket);
        const frames: Array<{ type: string }> = [];
        socket.addEventListener("message", e => { frames.push(JSON.parse(String(e.data))); });
        await new Promise<void>((ok, no) => {
          socket.addEventListener("open", () => ok());
          socket.addEventListener("error", () => no(new Error("upgrade")));
        });
        let open!: () => void;
        let reached = false;
        const wait = new Promise<void>(r => { open = r; });
        hold = wait;
        const event = Delivery.prototype.event;
        const spy = vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, ...args) {
          if (!reached && args[0].includes(v.accountId) && args[1].type === "consent.updated") { reached = true; await wait; }
          return event.apply(this, args);
        });
        const from = checked.length;
        try {
          expect((await legacy(id, f, true)).statusCode).toBe(200);
          await until("dispatch parked", () => reached);
          if (how !== "none") expect((await (how === "legacy" ? legacy(id, f, false) : v3Off(id, f))).statusCode).toBe(200);
          open();
          const mine = () => checked.slice(from).filter(c => c.account === v.accountId);
          // A push refused by its first eligibility check never reaches the provider, so there is nothing to wait for then.
          if (how === "none") await until("push checked", () => mine().length > 0);
          await app.notice.drain();
          await legacy(id, v, true); // a redundant ON by the viewer: its own echo is the fence
          await until("own echo", () => frames.some(x => x.type === "consent.updated"));
          await new Promise(r => setTimeout(r, 150));
          const mutual = frames.filter(x => x.type === "consent.updated").map(x => {
            const body = x as unknown as { offer?: { mutual: boolean }; state?: { mutual: boolean } };
            return (body.offer ?? body.state)!.mutual;
          });
          // One rise and the echo without an OFF; only the viewer's own echo with one.
          expect(mutual).toEqual(how === "none" ? [true, true] : [false]);
          expect(mine().filter(c => c.allowed)).toHaveLength(how === "none" ? 1 : 0);
        } finally {
          open();
          hold = undefined;
          spy.mockRestore();
        }
      });
    }
  }
});
