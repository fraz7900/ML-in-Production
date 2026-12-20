import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { AccessToken } from "livekit-server-sdk";
import type { Pool } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createWorld, joinedEvent } from "./join-fixtures.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import { joinChecker, JoinCheckError } from "./rooms/join-check.js";
import type { Services } from "./services.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { if (!skipDbTests) db = await isolatedDatabase(); }, 15000);
afterAll(async () => { await db?.close(); }, 15000);

async function send(app: ReturnType<typeof buildWebhookApp>, event: object) {
  const payload = JSON.stringify(event);
  const jwt = new AccessToken(db.config.LIVEKIT_API_KEY, db.config.LIVEKIT_API_SECRET, { ttl: 60 });
  jwt.sha256 = createHash("sha256").update(payload).digest("base64");
  return (await app.inject({ method: "POST", url: "/internal/livekit", payload,
    headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } })).statusCode;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

it.skipIf(skipDbTests)("1301 verified intake cannot wait forever for the COMMIT reply", async () => {
  const w = await createWorld(db.pool);
  const release = deferred();
  const sent = deferred();
  const pool = { connect: async () => ({
    query: async (sql: string) => {
      if (sql === "COMMIT") { sent.resolve(); await release.promise; }
      return { rows: [] };
    }, release() {},
  }) } as unknown as Pool;
  let removals = 0;
  const app = buildWebhookApp({ pool, config: db.config, check: async () => "allowed",
    failClosed: async () => { removals++; } });
  const response = send(app, joinedEvent(w, "PA_wait"));
  try {
    await sent.promise;
    const result = await Promise.race([response, delay(15000, "waiting")]);
    expect([result, removals]).toEqual([503, 1]);
  } finally {
    release.resolve();
    await response;
    await app.close();
  }
}, 21000);

it.skipIf(skipDbTests)("1305 COMMIT reply observed past Dc before timer delivery is late", async () => {
  let now = 0;
  let committed = false;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  const pool = { connect: async () => ({
    query: async (sql: string) => {
      if (sql.includes("FROM livekit_inbox")) return { rows: [
        { event_id: "EV_clock", kind: "participant_joined", work: "check", room_name: "no_call" },
      ] };
      // Simulate a poll callback delayed beyond the absolute deadline. No timer callback yet.
      if (sql === "COMMIT") { now += 2001; committed = true; }
      return { rows: [] };
    }, release() {},
  }) } as unknown as Pool;
  try {
    const result = await joinChecker({ pool, config: db.config } as Services).check("EV_clock")
      .catch((error: unknown) => error);
    expect(committed).toBe(true);
    expect(result).toBeInstanceOf(JoinCheckError);
  } finally { clock.mockRestore(); }
});

it.skipIf(skipDbTests)("AT-intake-late: a late successful intake starts no decision", async () => {
  const w = await createWorld(db.pool);
  const event = joinedEvent(w, "PA_late_intake");
  await db.pool.query(`CREATE FUNCTION hold_intake_commit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.75); RETURN NEW; END $$`);
  await db.pool.query(`CREATE CONSTRAINT TRIGGER hold_intake_commit AFTER INSERT ON livekit_inbox
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hold_intake_commit()`);
  const check = vi.fn(async () => "allowed" as const);
  const failClosed = vi.fn(async () => {});
  const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 250 };
  const app = buildWebhookApp({ pool: db.pool, config, check, failClosed });
  const saved = () => db.pool.query("SELECT state, work FROM livekit_inbox WHERE event_id = $1", [event.id]);
  try {
    expect(await send(app, event)).toBe(503);
    expect((await saved()).rows).toEqual([]);
    await expect.poll(async () => (await saved()).rows).toEqual([{ state: "pending", work: "check" }]);
    expect(check).not.toHaveBeenCalled();
    expect(failClosed).toHaveBeenCalledOnce();
  } finally {
    await app.close();
    await db.pool.query("DROP TRIGGER hold_intake_commit ON livekit_inbox");
  }
});
