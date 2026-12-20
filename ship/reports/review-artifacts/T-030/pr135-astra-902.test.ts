import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { idleMedia, PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("F-T-030-902 a handler throwing 503 after admission releases the slot", async () => {
  const suite = await isolatedDatabase();
  const scenario = new PairLockScenario(suite);
  const app = buildApp({ ...suite, config: { ...suite.config, DB_VIEWER_SLOTS: 1 }, media: idleMedia });
  try {
    const { viewer } = await import("./auth/routes.js");
    const { budgetExpired } = await import("./auth/deadline.js");
    const [user] = await scenario.users(1);
    let entered = 0;
    app.get("/admitted", async (request) => {
      await viewer(suite.pool, request);
      if (++entered === 1) throw budgetExpired();
      return { ok: true };
    });
    const request = () => app.inject({ method: "GET", url: "/admitted",
      headers: { authorization: `Bearer ${user!.sessionToken}` } });
    const failed = await request();
    expect([entered, failed.statusCode, failed.json()]).toEqual([1, 503, { error: "internal" }]);
    expect((await request()).statusCode).toBe(200);
    expect(entered).toBe(2);
  } finally {
    await scenario.finish();
    await app.close();
    await suite.close();
  }
}, 10_000);
