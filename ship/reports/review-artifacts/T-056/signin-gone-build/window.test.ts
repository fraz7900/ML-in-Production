// T-056: the 3000-a-second window against the real repair (75a45038d), with and without its condition.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { Worker } from "node:worker_threads";

import { newOpaqueId } from "../../projects/yaarian/packages/shared/dist/index.js";
import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { requestSignal } from "../../projects/yaarian/services/backend/src/admission.js";
import { digest } from "../../projects/yaarian/services/backend/src/auth/replace.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";
import { migrate } from "../../projects/yaarian/services/backend/src/db.js";
import { testDatabaseName, testDatabaseUrl } from "../../projects/yaarian/services/backend/src/test-db.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";

const SECONDS = 5, RATE = 3_000, SAMPLE_MS = 5;
const OUT = new URL("./window-numbers.json", import.meta.url);
const flags = globalThis as unknown as { __t056Loaded?: boolean; __t056Without?: boolean; __t056GaveUp: number };
const now = () => performance.timeOrigin + performance.now();
const PLAN = [{ kind: "quiet", without: false },
  ...[1, 2, 3].flatMap(() => [{ kind: "unknownLeave", without: true }, { kind: "unknownLeave", without: false }]),
  { kind: "unknownStay", without: false }];

const rank = (sorted: number[], share: number) =>
  Math.round((sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? 0) * 10) / 10;

it("measures the leaving phones against the repair", async () => {
  const url = await testDatabaseUrl();
  const database = testDatabaseName();
  const owner = createAppPool(url.href, 1);
  await migrate(owner);
  const config = readConfig({ ...process.env, DATABASE_URL: url.href });
  const pool = (max: number, name: string) => createAppPool(url.href, max, name);
  const pools = { foreground: pool(config.DB_FOREGROUND_POOL_SIZE, "yaarian_foreground"),
    maintenance: pool(config.DB_MAINTENANCE_POOL_SIZE, "yaarian_maintenance"),
    delivery: pool(config.DB_DELIVERY_POOL_SIZE, "yaarian_delivery"),
    preAuth: pool(config.DB_PRE_AUTH_POOL_SIZE, "yaarian_pre_auth") };

  const token = `yr1_${randomBytes(32).toString("base64url")}`, hash = digest(token), id = newOpaqueId("acct");
  const handle = `tester_${[...randomBytes(10)].map((byte) => String.fromCharCode(97 + byte % 26)).join("")}`;
  await owner.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set, status, languages)
    VALUES ($1, $2, '2026-12-16', true, true, 'active', '{en}')`, [id, handle]);
  await owner.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [hash, id]);

  const fresh = () => ({ maxWaiting: 0, checkoutsFailed: 0, selects: 0, selectsPhoneGone: 0 });
  let seen = fresh();
  pools.preAuth.on("connect", (client) => {
    const real = client.query.bind(client) as (...args: unknown[]) => unknown;
    client.query = ((...args: unknown[]) => {
      const [text, values] = args as [unknown, unknown[] | undefined];
      if (typeof text === "string" && text.includes("FROM sessions JOIN accounts") && values?.[0] !== hash) {
        seen.selects++;
        if (requestSignal().aborted) seen.selectsPhoneGone++;
      }
      return real(...args);
    }) as typeof client.query;
  });
  const realConnect = pools.preAuth.connect.bind(pools.preAuth) as (...args: unknown[]) => Promise<unknown> | undefined;
  pools.preAuth.connect = ((...args: unknown[]) => {
    const pending = realConnect(...args);
    seen.maxWaiting = Math.max(seen.maxWaiting, pools.preAuth.waitingCount);
    pending?.catch(() => { seen.checkoutsFailed++; });
    return pending;
  }) as typeof pools.preAuth.connect;

  const app = buildApp({ config, redisPrefix: newOpaqueId("suite"), pools, media: idleMedia });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as { port: number };
  expect(flags.__t056Loaded).toBe(true);
  const listening = await pools.preAuth.connect();
  await listening.query("LISTEN yaarian_session_revocation");

  let inFlight = 0, lastBusyAt = 0;
  app.server.on("request", (_request, response) => { inFlight++; response.once("close", () => { inFlight--; }); });
  const busy = () => inFlight > 0 || pools.preAuth.waitingCount > 0 || pools.preAuth.totalCount - pools.preAuth.idleCount > 1;
  const sampler = setInterval(() => { if (busy()) lastBusyAt = now(); }, SAMPLE_MS);
  const worker = new Worker(new URL("./phones.mjs", import.meta.url));

  const rows: Record<string, unknown>[] = [];
  try {
    const first = await app.inject({ url: "/v1/me/profile", headers: { authorization: `Bearer ${token}` } });
    expect(first.statusCode).toBe(200);
    for (const window of PLAN) {
      seen = fresh();
      flags.__t056Without = window.without;
      flags.__t056GaveUp = 0;
      const load = loadavg()[0]!;
      const lag = monitorEventLoopDelay({ resolution: 5 });
      lag.enable();
      const started = now();
      const result = await new Promise<Record<string, any>>((resolve, reject) => {
        worker.once("message", (answer) => answer.failed ? reject(new Error(answer.failed)) : resolve(answer));
        worker.postMessage({ port, kind: window.kind, rate: window.kind === "quiet" ? 0 : RATE, seconds: SECONDS,
          normalToken: token, tokens: [token] });
      });
      while (now() - lastBusyAt < 200 || busy()) await new Promise((r) => setTimeout(r, 20));
      lag.disable();
      // From the first phone to the pool being quiet again.
      const busySeconds = Math.max(SECONDS, (lastBusyAt - started) / 1_000);
      const times = (result.normal as { ms: number }[]).map(({ ms }) => ms).sort((a, b) => a - b);
      rows.push({ kind: window.kind, repair: !window.without, load: Math.round(load * 10) / 10, asked: times.length,
        refused: (result.normal as { status: number }[]).filter(({ status }) => status !== 200).length,
        medianMs: rank(times, 0.5), p95Ms: rank(times, 0.95), worstMs: rank(times, 1), ...seen,
        busySeconds: Math.round(busySeconds * 10) / 10, lookupsPerSecond: Math.round(seen.selects / busySeconds),
        gaveUp: flags.__t056GaveUp, loopDelayP99Ms: Math.round(lag.percentile(99) / 1e5) / 10,
        loopDelayMaxMs: Math.round(lag.max / 1e5) / 10, phones: result.sent, reachedPerSecond: Math.round(result.reached),
        skipped: result.skipped, socketErrors: result.errors, unanswered: result.unanswered, phoneStatuses: result.statuses });
      writeFileSync(OUT, JSON.stringify({ seconds: SECONDS, rate: RATE, head: "75a45038d",
        poolSizes: { preAuth: config.DB_PRE_AUTH_POOL_SIZE, heldByListen: 1 }, windows: rows }, null, 1));
    }
  } finally {
    clearInterval(sampler);
    await worker.terminate();
    listening.release(true);
    app.server.closeAllConnections();
    await app.close();
    await Promise.all(Object.values(pools).map((one) => one.end()));
    await owner.end();
    const admin = new URL(url.href);
    admin.pathname = "/postgres";
    const root = createAppPool(admin.href, 1);
    if (database !== "yaarian_t056si_test") throw new Error("not this measurement's database");
    // This run's database and the repair's test database, both this agent's own.
    await root.query("DROP DATABASE IF EXISTS yaarian_t056si_test WITH (FORCE)");
    await root.query("DROP DATABASE IF EXISTS yaarian_t056si_test_guard_test WITH (FORCE)");
    await root.query("DROP DATABASE IF EXISTS yaarian_t056sg_test WITH (FORCE)");
    await root.query("DROP DATABASE IF EXISTS yaarian_t056sg_test_guard_test WITH (FORCE)");
    const left = await root.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_t056s%'");
    process.stdout.write(`databases of t056s* left: ${JSON.stringify(left.rows)}\n`);
    await root.end();
  }
}, 180_000);
