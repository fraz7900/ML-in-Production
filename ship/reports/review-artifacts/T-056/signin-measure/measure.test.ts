// T-056, D-610: can phones that connect and leave use up the database connections for sign-in? A measurement only.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { Worker } from "node:worker_threads";

import { newOpaqueId } from "../../projects/yaarian/packages/shared/dist/index.js";
import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { requestSignal } from "../../projects/yaarian/services/backend/src/admission.js";
import { digest } from "../../projects/yaarian/services/backend/src/auth/replace.js";
import { FILES_POOL_SIZE, readConfig } from "../../projects/yaarian/services/backend/src/config.js";
import { migrate } from "../../projects/yaarian/services/backend/src/db.js";
import { testDatabaseName, testDatabaseUrl } from "../../projects/yaarian/services/backend/src/test-db.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";

const TRIAL = process.env.T056_TRIAL === "1";
const SECONDS = TRIAL ? 1 : 10;
const RATES = [50, 200, 500];
const PEOPLE = 20;
const SAMPLE_MS = 5;
const OUT = new URL(TRIAL ? "./numbers-trial.json" : "./numbers.json", import.meta.url);
const flags = globalThis as unknown as { __t056Loaded?: boolean; __t056GiveUp?: boolean; __t056GaveUp: number };
const now = () => performance.timeOrigin + performance.now();

type Window = { pass: number; kind: string; rate: number; giveUp?: boolean; seconds?: number };
function plan(): Window[] {
  const quiet = (pass: number): Window => ({ pass, kind: "quiet", rate: 0 });
  const block = (pass: number, rate: number): Window[] =>
    ["unknownLeave", "unknownStay", "realLeave", "fileLeave"].map((kind) => ({ pass, kind, rate }));
  if (TRIAL) {
    return [quiet(1), ...block(1, 500), { pass: 1, kind: "unknownLeave", rate: 500, giveUp: true },
      { pass: 1, kind: "unknownLeave", rate: 3_000 }, { pass: 1, kind: "unknownStay", rate: 3_000 },
      { pass: 1, kind: "unknownLeave", rate: 3_000, giveUp: true }, quiet(1)];
  }
  const passes = [1, 2].flatMap((pass) => [quiet(pass), ...RATES.flatMap((rate) => block(pass, rate)), quiet(pass)]);
  // Beyond the brief: the trial showed no queue at 500 a second and one at 3000. Shorter windows, to stay in six minutes.
  const extra = (kind: string, rate: number, giveUp = false): Window => ({ pass: 3, kind, rate, giveUp, seconds: 5 });
  return [...passes, ...[1_500, 3_000].flatMap((rate) =>
    [extra("unknownLeave", rate), extra("unknownStay", rate), extra("unknownLeave", rate, true)]),
  extra("fileLeave", 3_000), extra("realLeave", 3_000), extra("realLeave", 3_000, true)];
}

const rank = (sorted: number[], share: number) =>
  Math.round((sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? 0) * 10) / 10;

it("measures sign-in under phones that connect and leave", async () => {
  const url = await testDatabaseUrl();
  const database = testDatabaseName();
  const owner = createAppPool(url.href, 1);
  await migrate(owner);
  const config = { ...readConfig({ ...process.env, DATABASE_URL: url.href }), FILES: "on" as const, FILES_MAX_TOTAL_MB: 100 };
  // The pools of createAppPools (app.ts), made here so that they can be watched.
  const pool = (max: number, name: string) => createAppPool(url.href, max, name);
  const pools = { foreground: pool(config.DB_FOREGROUND_POOL_SIZE, "yaarian_foreground"),
    maintenance: pool(config.DB_MAINTENANCE_POOL_SIZE, "yaarian_maintenance"),
    delivery: pool(config.DB_DELIVERY_POOL_SIZE, "yaarian_delivery"),
    preAuth: pool(config.DB_PRE_AUTH_POOL_SIZE, "yaarian_pre_auth"), files: pool(FILES_POOL_SIZE, "yaarian_files") };

  const person = async () => {
    const id = newOpaqueId("acct"), token = `yr1_${randomBytes(32).toString("base64url")}`;
    await owner.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set, status, languages)
      VALUES ($1, $2, '2026-12-16', true, true, 'active', '{en}')`, [id, `tester_${[...randomBytes(10)].map((byte) => String.fromCharCode(97 + byte % 26)).join("")}`]);
    await owner.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [digest(token), id]);
    return token;
  };
  const normalToken = await person(), normalHash = digest(normalToken);
  const tokens: string[] = [];
  for (let i = 0; i < PEOPLE; i++) tokens.push(await person());

  // What the sign-in pool does, for the window that runs.
  const fresh = () => ({ maxWaiting: 0, checkoutsFailed: 0, selects: 0, selectsPhoneGone: 0 });
  let seen = fresh();
  pools.preAuth.on("connect", (client) => {
    const real = client.query.bind(client) as (...args: unknown[]) => unknown;
    client.query = ((...args: unknown[]) => {
      const [text, values] = args as [unknown, unknown[] | undefined];
      if (typeof text === "string" && text.includes("FROM sessions JOIN accounts") && values?.[0] !== normalHash) {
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

  const app = buildApp({ config, redisPrefix: newOpaqueId("suite"), pools, media: idleMedia,
    fileKinds: [{ name: "trial", maxBytes: 100_000, perDay: 1_000, lastTenth: false, types: ["image/jpeg"], type: "image/jpeg",
      parties: async () => [], rule: async () => {}, use: async () => {},
      read: (viewer: string, file: string) => `${file}.owner_id = ${viewer}` }],
    fileRoutes: (made) => made({ kind: "trial", method: "PUT", url: "/v1/trial/:target",
      target: (request) => (request.params as { target: string }).target, answer: (_reply, id) => ({ id }) }) });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as { port: number };
  expect(flags.__t056Loaded).toBe(true);
  // A running server with one events socket keeps one sign-in connection checked out for LISTEN (revocations.ts).
  const listening = await pools.preAuth.connect();
  await listening.query("LISTEN yaarian_session_revocation");

  let inFlight = 0;
  app.server.on("request", (_request, response) => { inFlight++; response.once("close", () => { inFlight--; }); });
  let lastBusyAt = 0;
  const busy = () => inFlight > 0 || pools.preAuth.waitingCount > 0 ||
    pools.preAuth.totalCount - pools.preAuth.idleCount > 1;
  const sampler = setInterval(() => { if (busy()) lastBusyAt = now(); }, SAMPLE_MS);

  const worker = new Worker(new URL("./phones.mjs", import.meta.url));
  const runWindow = (window: Window) => new Promise<Record<string, any>>((resolve, reject) => {
    worker.once("message", (result) => result.failed ? reject(new Error(result.failed)) : resolve(result));
    worker.postMessage({ port, kind: window.kind, rate: window.rate, seconds: window.seconds ?? SECONDS, normalToken, tokens });
  });

  const rows: Record<string, unknown>[] = [];
  const started = now();
  try {
    const first = await app.inject({ url: "/v1/me/profile", headers: { authorization: `Bearer ${normalToken}` } });
    expect(first.statusCode).toBe(200);
    for (const window of plan()) {
      seen = fresh();
      flags.__t056GiveUp = window.giveUp === true;
      flags.__t056GaveUp = 0;
      const lag = monitorEventLoopDelay({ resolution: 5 });
      lag.enable();
      const result = await runWindow(window);
      while (now() - lastBusyAt < 200 || busy()) await new Promise((r) => setTimeout(r, 20));
      lag.disable();
      const times = (result.normal as { status: number; ms: number }[]).map(({ ms }) => ms).sort((a, b) => a - b);
      const statuses: Record<string, number> = {};
      for (const { status } of result.normal) statuses[status] = (statuses[status] ?? 0) + 1;
      rows.push({ ...window, giveUp: window.giveUp === true, asked: times.length, medianMs: rank(times, 0.5),
        p95Ms: rank(times, 0.95), worstMs: rank(times, 1), not200: times.length - (statuses["200"] ?? 0), statuses,
        ...seen, gaveUp: flags.__t056GaveUp, quietMsAfterLastPhone: window.rate ? Math.max(0, Math.round(lastBusyAt - result.lastPhoneAt)) : 0,
        phones: result.sent, reachedPerSecond: Math.round(result.reached), skipped: result.skipped,
        socketErrors: result.errors, unanswered: result.unanswered, phoneStatuses: result.statuses,
        loopDelayP99Ms: Math.round(lag.percentile(99) / 1e5) / 10, atSecond: Math.round((now() - started) / 1_000) });
      writeFileSync(OUT, JSON.stringify({ seconds: SECONDS, poolSizes: { preAuth: config.DB_PRE_AUTH_POOL_SIZE,
        heldByListen: 1, foreground: config.DB_FOREGROUND_POOL_SIZE, files: FILES_POOL_SIZE,
        viewerSlots: config.DB_VIEWER_SLOTS }, windows: rows }, null, 1));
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
    await root.query("DROP DATABASE IF EXISTS yaarian_t056si_test WITH (FORCE)");
    await root.query("DROP DATABASE IF EXISTS yaarian_t056si_test_guard_test WITH (FORCE)");
    await root.end();
  }
}, 420_000);
