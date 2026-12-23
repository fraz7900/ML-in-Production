// REVIEW: what the loop does while the ring sweep holds a ring it has already written (diagnostic, 12 rounds).
import type { PoolClient } from "pg";
import { expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

it("the loop beside a held, already expired ring", async () => {
  const suite = await isolatedDatabase();
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const pool = createAppPool(suite.config.DATABASE_URL, 6);
  const codes: string[] = [];
  pool.on("connect", (client) => {
    (client as unknown as { connection: NodeJS.EventEmitter }).connection
      .on("errorMessage", (message: { code?: string }) => { codes.push(message.code ?? "?"); });
  });
  const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
  const app = buildApp({ config, pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  const people = callPeople(app, pool);
  const services = { pool, config, delivery: new Delivery(undefined), media: idleMedia, warnRoomCleanup: () => undefined } as unknown as Services;
  try {
    for (let round = 0; round < 12; round++) {
      const call = await people.friendCall("ringing");
      await people.ringOut(pool, call.id);
      await pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.caller.accountId]);
      codes.length = 0;
      const holder: PoolClient = await pool.connect();
      await holder.query("BEGIN");
      await holder.query("UPDATE calls SET state = 'expired' WHERE id = $1", [call.id]);
      const { pid } = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
      const started = performance.now();
      let done = 0;
      const running = mustEndPasses(services, new AbortController().signal)().then(() => { done = performance.now() - started; });
      let seen = 0;
      let polls = 0;
      while (!done) {
        const at = performance.now();
        seen += (await pool.query("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rowCount ?? 0;
        polls++;
        if (performance.now() - at > 100) process.stdout.write(`  slow poll ${Math.round(performance.now() - at)} ms\n`);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      await running;
      await holder.query("COMMIT");
      holder.release();
      process.stdout.write(`round ${round}: pass ${Math.round(done)} ms, seen waiting ${seen} of ${polls} polls, errors ${JSON.stringify(codes)}\n`);
      expect((await pool.query("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0].state).toBe("expired");
    }
  } finally {
    await app.close();
    await pool.end();
    await suite.close();
  }
});
