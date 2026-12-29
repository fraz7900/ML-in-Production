// T-056: the design memo's flood cells against the waiting line, each with and without it.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { Worker } from "node:worker_threads";

import { newOpaqueId } from "../../projects/yaarian/packages/shared/dist/index.js";
import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { digest } from "../../projects/yaarian/services/backend/src/auth/replace.js";
import { SignInLine } from "../../projects/yaarian/services/backend/src/auth/sign-in-line.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";
import { migrate } from "../../projects/yaarian/services/backend/src/db.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { testDatabaseUrl } from "../../projects/yaarian/services/backend/src/test-db.js";

const SECONDS = Number(process.env.T056_SECONDS ?? 30);
const SCALE = Number(process.env.T056_SCALE ?? 1); // under 1 only to try the script out
const SAMPLE_MS = 5, REAL_KEYS = 20;
const OUT = new URL(`./${process.env.T056_OUT ?? "flood-numbers.json"}`, import.meta.url);
const flags = globalThis as unknown as { __t056Loaded?: boolean; __t056NoLine?: boolean };
const now = () => performance.timeOrigin + performance.now();
const CELLS = [
  { cell: "stay 1500, person seen", kind: "unknownStay", rate: 1_500, seen: true },
  { cell: "stay 3000, person seen", kind: "unknownStay", rate: 3_000, seen: true },
  { cell: "stay 1500, person not seen", kind: "unknownStay", rate: 1_500, seen: false },
  { cell: "stay 3000, person not seen", kind: "unknownStay", rate: 3_000, seen: false },
  { cell: "20 real keys stay 3000", kind: "realStay", rate: 3_000, seen: true },
  { cell: "leave 3000 (control)", kind: "unknownLeave", rate: 3_000, seen: true },
];

const rank = (sorted: number[], share: number) =>
  Math.round((sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? 0) * 10) / 10;

// The line's length: those who entered and whose lookup has not begun.
let waiting = 0, maxLine = 0;
const run = SignInLine.prototype.run;
SignInLine.prototype.run = function (this: SignInLine, key, signal, deadline, lookup) {
  let begun = false;
  waiting++;
  const out = run.call(this, key, signal, deadline, () => { begun = true; waiting--; return lookup(); })
    .finally(() => { if (!begun) waiting--; });
  maxLine = Math.max(maxLine, waiting);
  return out;
} as typeof run;

it("measures the flood cells with and without the line", async () => {
  const url = await testDatabaseUrl();
  const owner = createAppPool(url.href, 1);
  await migrate(owner);
  const config = readConfig({ ...process.env, DATABASE_URL: url.href });
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined); // the limits per account are not measured

  async function account() {
    const token = `yr1_${randomBytes(32).toString("base64url")}`, id = newOpaqueId("acct");
    const handle = `tester_${[...randomBytes(10)].map((byte) => String.fromCharCode(97 + byte % 26)).join("")}`;
    await owner.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set, status, languages)
      VALUES ($1, $2, '2026-12-16', true, true, 'active', '{en}')`, [id, handle]);
    await owner.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [digest(token), id]);
    return token;
  }

  const worker = new Worker(new URL("./phones.mjs", import.meta.url));
  const rows: Record<string, unknown>[] = [];

  async function measure(cell: (typeof CELLS)[number], line: boolean) {
    const pool = (max: number, name: string) => createAppPool(url.href, max, name);
    const pools = { foreground: pool(config.DB_FOREGROUND_POOL_SIZE, "yaarian_foreground"),
      maintenance: pool(config.DB_MAINTENANCE_POOL_SIZE, "yaarian_maintenance"),
      delivery: pool(config.DB_DELIVERY_POOL_SIZE, "yaarian_delivery"),
      preAuth: pool(config.DB_PRE_AUTH_POOL_SIZE, "yaarian_pre_auth") };
    const person = await account();
    const tokens = cell.kind === "realStay" ? await Promise.all(Array.from({ length: REAL_KEYS }, account)) : [];
    let selects = 0, maxPoolWaiting = 0, logLines = 0, fullLines = 0;
    const mine = digest(person); // every lookup but the person's is the crowd's
    pools.preAuth.on("connect", (client) => {
      const real = client.query.bind(client) as (...args: unknown[]) => unknown;
      client.query = ((...args: unknown[]) => {
        const [text, values] = args as [unknown, string[] | undefined];
        if (typeof text === "string" && text.includes("FROM sessions JOIN accounts") && values?.[0] !== mine) {
          selects++;
        }
        return real(...args);
      }) as typeof client.query;
    });
    const app = buildApp({ config, redisPrefix: newOpaqueId("suite"), pools, media: idleMedia,
      log: (text: string) => { logLines++; if (text.includes("database_pool_full")) fullLines++; } });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as { port: number };
    const listening = await pools.preAuth.connect();
    await listening.query("LISTEN yaarian_session_revocation");
    let inFlight = 0, lastBusyAt = 0;
    app.server.on("request", (_request, response) => { inFlight++; response.once("close", () => { inFlight--; }); });
    const busy = () => inFlight > 0 || waiting > 0 || pools.preAuth.waitingCount > 0;
    const sampler = setInterval(() => {
      if (busy()) lastBusyAt = now();
      maxPoolWaiting = Math.max(maxPoolWaiting, pools.preAuth.waitingCount);
    }, SAMPLE_MS);
    try {
      flags.__t056NoLine = !line;
      // Seen: the person, and the real keys, have signed in once on this server.
      for (const token of [...(cell.seen ? [person] : []), ...tokens]) {
        const first = await app.inject({ url: "/v1/me/profile", headers: { authorization: `Bearer ${token}` } });
        expect(first.statusCode).toBe(200);
      }
      maxLine = maxPoolWaiting = selects = 0;
      logLines = 0;
      const load = loadavg()[0]!;
      const lag = monitorEventLoopDelay({ resolution: 5 });
      lag.enable();
      const started = now();
      const result = await new Promise<Record<string, any>>((resolve, reject) => {
        worker.once("message", (answer) => answer.failed ? reject(new Error(answer.failed)) : resolve(answer));
        worker.postMessage({ port, kind: cell.kind, rate: cell.rate * SCALE, seconds: SECONDS, normalToken: person, tokens });
      });
      while (now() - lastBusyAt < 200 || busy()) await new Promise((r) => setTimeout(r, 20));
      lag.disable();
      const busySeconds = Math.max(SECONDS, (lastBusyAt - started) / 1_000);
      const asked = result.normal as { status: number; ms: number }[];
      const times = asked.map(({ ms }) => ms).sort((a, b) => a - b);
      const firstOk = asked.findIndex(({ status }) => status === 200);
      const row = { cell: cell.cell, line, loadAtStart: Math.round(load * 10) / 10, loadAtEnd: Math.round(loadavg()[0]! * 10) / 10, tries: asked.length,
        refused: asked.filter(({ status }) => status !== 200).length, triesToFirst200: firstOk < 0 ? null : firstOk + 1,
        medianMs: rank(times, 0.5), p95Ms: rank(times, 0.95), worstMs: rank(times, 1), longestLine: maxLine,
        longestPoolQueue: maxPoolWaiting, crowdSelects: selects, lookupsPerSecond: Math.round(selects / busySeconds),
        loopDelayP99Ms: Math.round(lag.percentile(99) / 1e5) / 10, loopDelayMaxMs: Math.round(lag.max / 1e5) / 10,
        logLines, poolFullLines: fullLines, phones: result.sent, reachedPerSecond: Math.round(result.reached),
        skipped: result.skipped, socketErrors: result.errors, unanswered: result.unanswered, phoneStatuses: result.statuses };
      rows.push(row);
      process.stdout.write(`${JSON.stringify(row)}\n`);
      writeFileSync(OUT, JSON.stringify({ seconds: SECONDS, scale: SCALE, windows: rows }, null, 1));
    } finally {
      clearInterval(sampler);
      listening.release(true);
      app.server.closeAllConnections();
      await app.close();
      await Promise.all(Object.values(pools).map((one) => one.end()));
    }
  }

  try {
    for (const cell of CELLS.filter((one) => one.cell === (process.env.T056_CELL ?? one.cell))) for (const line of [false, true]) await measure(cell, line);
    expect(flags.__t056Loaded).toBe(true);
  } finally {
    await worker.terminate();
    await owner.end();
  }
}, 1_200_000);
