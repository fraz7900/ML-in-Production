// F4: the whole server with its own pools, as the executable starts it. Needs SET=faults-f4 FAULT=quick (first pass after 1 s).
import { createHash } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { createInvitation } from "@src/auth/invitations.js";
import { isolatedDatabase } from "@src/test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("F4 in the server", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { await suite.close(); });
  const old = async () => {
    const code = await createInvitation(suite.pool, 3600);
    const hash = createHash("sha256").update(code).digest("hex");
    await suite.pool.query("UPDATE invitations SET created_at = now() - interval '9 days', expires_at = now() - interval '25 hours' WHERE code_hash = $1", [hash]);
    return async () => (await suite.pool.query("SELECT 1 FROM invitations WHERE code_hash = $1", [hash])).rowCount === 1;
  };
  const server = async (lines: string[]) => {
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, maintenance: true, log: (line: string) => { lines.push(line); } });
    await startServer(app, 0);
    return app;
  };
  const stop = async (app: Awaited<ReturnType<typeof server>>) => {
    const from = performance.now();
    const how = await Promise.race([app.close().then(() => "stopped", (error: Error) => `REJECTED ${error.message}`), pause(20_000).then(() => "HANGS")]);
    return [how, Math.round(performance.now() - from)] as const;
  };

  it("cleans by itself, two servers at once, and stops before, during and after a pass", async () => {
    const lines: string[] = [];
    const first = await old();
    const early = await server(lines);
    console.log("F4APP stop before the first pass", await stop(early), "row there", await first());
    await pause(1_500);
    expect(await first()).toBe(true);
    const [a, b] = [await server(lines), await server(lines)];
    await pause(2_500);
    console.log("F4APP two servers, row there after their first pass", await first(), "failures", lines.filter((l) => l.includes("small_clean")).length);
    expect(await first()).toBe(false);
    console.log("F4APP stops after a pass", await stop(a), await stop(b));
    // Both tables are locked while the pass begins and the stop comes.
    const second = await old();
    const c = await server(lines);
    const holder = await suite.pool.connect();
    await holder.query("BEGIN; LOCK account_erasures, invitations IN ACCESS EXCLUSIVE MODE");
    await pause(1_000);
    const how = await stop(c);
    await holder.query("ROLLBACK");
    holder.release();
    console.log("F4APP stop during a pass that waits for locks", how, "row there", await second(), "lines", lines.filter((l) => l.includes("small_clean")));
    expect(how[0]).toBe("stopped");
  });
});
