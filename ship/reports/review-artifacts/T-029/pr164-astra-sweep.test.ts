import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { warmEligibleFriendships } from "./consent/routes.js";
import { Delivery } from "./delivery.js";
import { PairLockScenario, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("T-029 S5b legacy consent routes (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  const path = (version: "v1" | "v2", id: string) => `/${version}/friendships/${id}/call-consent`;
  it("[P-deadlock] legacy consent GET, confirm, PUT and the sweep with block, accept, request, chat and report on overlapping pairs: no 5xx in any id order", async () => {
    for (const rotation of [0, 1, 2]) {
      const users = await s.users(3);
      const [a, b, c] = [0, 1, 2].map((k) => users[(k + rotation) % 3]!);
      const ab = await s.callEnabled(a!, b!);
      const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", c, { to: b!.accountId, introPromptId: "new_here" });
      const requestId = sent.json<{ id: string }>().id;
      const receipt = (await s.send(s.role("setup"), "GET", path("v2", ab), a)).json<{ receipt: string }>().receipt;
      const services = { pool: s.role("p9").pool, config: suite.config, delivery: new Delivery(undefined) } as unknown as Services;
      const run = (name: string, request: (role: Role) => Promise<{ statusCode: number }>) => request(s.role(name));
      let candidates = 0;
      const actual = services.pool.query.bind(services.pool);
      services.pool.query = (async (...args: any[]) => {
        const result = await (actual as any)(...args);
        if (String(args[0]).includes("warmed_up_at IS NULL")) candidates += result.rows.length;
        return result;
      }) as typeof services.pool.query;
      const responses = await Promise.all([
        run("p1", (r) => s.send(r, "GET", path("v1", ab), a)),
        run("p2", (r) => s.send(r, "GET", path("v2", ab), b)),
        run("p3", (r) => s.send(r, "POST", `/v2/friendships/${ab}/call-consent/confirm`, a, { receipt })),
        run("p4", (r) => s.send(r, "PUT", path("v1", ab), b, { friendshipId: ab, enabled: false })),
        run("p5", (r) => s.send(r, "POST", "/v1/blocks", b, { accountId: a!.accountId })),
        run("p6", (r) => s.send(r, "POST", `/v1/friend-requests/${requestId}/actions`, b, { requestId, action: "accept" })),
        run("p7", (r) => s.send(r, "POST", "/v1/friend-requests", a, { to: c!.accountId, introPromptId: "new_here" })),
        run("p8", (r) => s.chat(ab, a!, r)),
        run("p10", (r) => s.send(r, "POST", "/v1/reports", c, { targetAccountId: b!.accountId, context: "profile", category: "other" })),
        warmEligibleFriendships(services).then(() => ({ statusCode: 200 })),
      ]);
      expect(candidates).toBeGreaterThan(0);
      expect(responses.map((response) => response.statusCode).filter((status) => status >= 500)).toEqual([]);
    }
  });

});
