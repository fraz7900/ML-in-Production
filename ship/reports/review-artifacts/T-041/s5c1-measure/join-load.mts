// T-041 S5c1, design test 13 (a measurement, not a committed test): healthy joins of unrelated calls on a maintenance pool
// of 3 connections, beside the app's own timers (the must-end loop among them), one long clean-up and the 30-second loop,
// both loops on rows that stay held for the whole run.
import { setTimeout as sleep } from "node:timers/promises";

import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { createWorld, insertJoin, type World } from "../../projects/yaarian/services/backend/src/join-fixtures.js";
import { processInboxEvent } from "../../projects/yaarian/services/backend/src/rooms/join-check.js";
import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { createOccupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const HELD = 5;
const CLEANUPS = 10;
const RUN_MS = 50_000;
const JOIN_EVERY_MS = 700;

const suite = await isolatedDatabase();
const url = suite.config.DATABASE_URL;
const pools = { foreground: createAppPool(url, 4, "s5c1_fg"), maintenance: createAppPool(url, 3, "s5c1_maintenance"),
  delivery: createAppPool(url, 2, "s5c1_delivery"), preAuth: createAppPool(url, 2, "s5c1_preauth") };

// Lock timeouts on the maintenance pool, by the limit the transaction had set: 250 ms is the must-end loop.
const lockTimeouts = new Map<string, number>();
pools.maintenance.on("connect", (client) => {
  let limit = "other";
  const query = client.query.bind(client) as (...args: unknown[]) => unknown;
  (client as unknown as { query: (...args: unknown[]) => unknown }).query = (...args) => {
    const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string } | undefined)?.text;
    limit = /lock_timeout = '?(\d+)/.exec(text ?? "")?.[1] ?? limit;
    return query(...args);
  };
  (client as unknown as { connection: NodeJS.EventEmitter }).connection.on("errorMessage", (message: { code?: string }) => {
    if (message.code === "55P03") lockTimeouts.set(limit, (lockTimeouts.get(limit) ?? 0) + 1);
  });
});

const worlds = new Map<string, World>();
const held = new Set<string>();
let longCloses = 0;
const media: Media = {
  probe: async () => null, open: async () => "RM_x", occupied: async () => true, remove: async () => undefined,
  // The long clean-up: each close takes 6 s, inside the clean-up's transaction.
  close: async () => { longCloses++; await sleep(6_000); },
  rooms: async (names) => { await sleep(300); return names.flatMap((name) => {
    const world = worlds.get(name);
    return world ? [{ name, sid: world.sid, metadata: world.nonce }] : [];
  }); },
  // Held calls look empty, so that the 30-second loop tries to end them; the others have two people.
  participants: async (id) => (held.has(id) ? [] : [{ identity: "a", sid: "PA_a" }, { identity: "b", sid: "PA_b" }]),
};

const logged = new Map<string, number>();
const app = buildApp({ config: suite.config, pools, redisPrefix: suite.redisPrefix, media, maintenance: true, log: (line) => {
  const code = (JSON.parse(line) as { error?: string }).error;
  if (code) logged.set(code, (logged.get(code) ?? 0) + 1);
} });
const services = { pool: pools.maintenance, config: suite.config, media, warnRoomCleanup: () => undefined,
  warnJoinRefused: () => undefined, warnUnpersistedRemoval: () => undefined, rate: {},
  delivery: { event: async () => undefined, standard: () => undefined, warnDropped: () => undefined } } as unknown as Services;

const holder = createAppPool(url, 1, "s5c1_holder");
const lock = await holder.connect();
try {
  for (let i = 0; i < HELD; i++) {
    const world = await createWorld(suite.pool);
    worlds.set(world.id, world);
    held.add(world.id);
    await suite.pool.query("INSERT INTO blocks VALUES ($1, $2)", [world.caller, world.callee]);
  }
  // This connection holds its rows for the whole run, which the pool's own limit would end.
  await lock.query("SET idle_in_transaction_session_timeout = 0");
  await lock.query("BEGIN");
  await lock.query("SELECT 1 FROM calls WHERE id = ANY($1) FOR NO KEY UPDATE", [[...held]]);
  for (let i = 0; i < CLEANUPS; i++) {
    const world = await createWorld(suite.pool, "ended");
    await suite.pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [world.id]);
  }
  await app.ready();

  let running = true;
  // The 30-second loop with its own time: 9 s pass for it between two looks, so every pass from the fifth on ends.
  const occupancy = createOccupancy();
  let looks = 0;
  let passes = 0;
  const half = (async () => {
    while (running) {
      await occupancy.pass(services, () => looks * 9_000).catch(() => undefined);
      looks++;
      passes++;
      await sleep(1_000);
    }
  })();
  const joins: Array<{ ms: number; outcome: string }> = [];
  const pending: Array<Promise<unknown>> = [];
  const end = Date.now() + RUN_MS;
  while (Date.now() < end) {
    const world = await createWorld(suite.pool);
    worlds.set(world.id, world);
    const join = await insertJoin(suite.pool, world);
    const started = Date.now();
    pending.push(processInboxEvent(services, join.id).then(
      (outcome) => joins.push({ ms: Date.now() - started, outcome }),
      () => joins.push({ ms: Date.now() - started, outcome: "UNDECIDED" })));
    await sleep(JOIN_EVERY_MS);
  }
  await Promise.all(pending);
  running = false;
  await half;

  const outcomes = new Map<string, number>();
  for (const join of joins) outcomes.set(join.outcome, (outcomes.get(join.outcome) ?? 0) + 1);
  const ms = joins.map((join) => join.ms).sort((a, b) => a - b);
  process.stdout.write(`RESULT joins ${joins.length} ${JSON.stringify(Object.fromEntries(outcomes))}; ms median ${ms[Math.floor(ms.length / 2)]}, `
    + `p95 ${ms[Math.floor(ms.length * 0.95)]}, longest ${ms.at(-1)}; lock timeouts ${JSON.stringify(Object.fromEntries(lockTimeouts))}; `
    + `long closes ${longCloses}; 30-second passes ${passes}; logged ${JSON.stringify(Object.fromEntries(logged))}\n`);
} finally {
  await lock.query("ROLLBACK");
  lock.release();
  await holder.end();
  await app.close();
  await Promise.all(Object.values(pools).map((pool) => pool.end()));
  await suite.close();
}
