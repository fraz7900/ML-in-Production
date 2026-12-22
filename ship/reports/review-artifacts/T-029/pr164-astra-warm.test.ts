// In a scratch copy, skip account_a at the queueConsent call in warmUp. The original H-122 passes and this fails.
import { randomUUID } from "node:crypto";

import { RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { Delivery } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const until = async (condition: () => boolean | Promise<boolean>, ms = 6_000) => {
  for (const start = Date.now(); !await condition(); await new Promise<void>((resolve) => setTimeout(resolve, 20))) {
    if (Date.now() - start > ms) throw new Error("timed out");
  }
};
describe.skipIf(skipDbTests)("T-029 S5b legacy guards H-122 and H-123 (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let counter = 0;
  const pushes: Array<{ account: string; kind: string }> = [];
  const voips: string[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, push: {
      standard: async (account, payload) => { pushes.push({ account, kind: payload.kind }); },
      voip: async (account) => { voips.push(account); },
    } });
  }, 15_000);
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: "GET" | "PUT" | "POST", url: string, who: RegisterResponse, payload?: object) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${who.sessionToken}` }, ...(payload && { payload }) });
  async function user() {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: `guard_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(response.json());
  }
  async function friends(warmed: boolean) {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const request = await send("POST", "/v1/friend-requests", a!, { to: b!.accountId, introPromptId: "new_here" });
    const { id: requestId } = request.json<{ id: string }>();
    await send("POST", `/v1/friend-requests/${requestId}/actions`, b!, { requestId, action: "accept" });
    const { rows } = await suite.pool.query<{ id: string }>("SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2", [a!.accountId, b!.accountId]);
    if (warmed) await suite.pool.query("UPDATE friendships SET warmed_up_at = now() WHERE id = $1", [rows[0]!.id]);
    return { id: rows[0]!.id, a: a!, b: b! };
  }
  const on = (id: string, who: RegisterResponse) => send("PUT", `/v1/friendships/${id}/call-consent`, who, { friendshipId: id, enabled: true });

  it("H-122 (legacy): five messages each before 24 h, both ON, then a call: ring and VoIP delivered, the warm-up event precedes the mutual one", async () => {
    const f = await friends(false);
    const events: Array<{ account: string; mine: boolean; warmedUp: boolean; mutual: boolean }> = [];
    const original = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, accounts, body, ...args) {
      if (body.type === "consent.updated" && body.state.friendshipId === f.id) {
        for (const account of accounts) events.push({ account, mine: body.state.mine, warmedUp: body.state.warmedUp, mutual: body.state.mutual });
      }
      return original.call(this, accounts, body, ...args);
    });
    for (let n = 0; n < 5; n++) {
      for (const sender of [f.a, f.b]) {
        const reply = await send("POST", `/v1/friendships/${f.id}/messages`, sender, { friendshipId: f.id, text: `m${n}` });
        expect(reply.statusCode).toBe(201);
      }
    }
    await until(async () => (await suite.pool.query<{ w: boolean }>("SELECT warmed_up_at IS NOT NULL AS w FROM friendships WHERE id = $1", [f.id])).rows[0]!.w);
    expect((await on(f.id, f.a)).statusCode).toBe(200);
    expect((await on(f.id, f.b)).statusCode).toBe(200);
    const created = await send("POST", "/v1/calls", f.a, { friendshipId: f.id });
    expect(created.statusCode).toBe(201);
    await until(() => voips.includes(f.b.accountId));
    for (const account of [f.a.accountId, f.b.accountId]) {
      const mine = events.filter((event) => event.account === account);
      expect(mine.filter(event => event.warmedUp && !event.mine)).toHaveLength(1);
      const warm = mine.findIndex((event) => event.warmedUp && !event.mine);
      const mutual = mine.findIndex((event) => event.mutual);
      expect(warm, `${account} got a warm-up event`).toBeGreaterThanOrEqual(0);
      if (mutual >= 0) expect(warm).toBeLessThan(mutual);
    }
    expect(events.some((event) => event.mutual)).toBe(true);
  });
});
