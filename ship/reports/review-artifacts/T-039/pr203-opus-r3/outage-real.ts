// Real Postgres and real backend. Only the admin connection of this run goes through a proxy of this script,
// and only the proxy is "switched off". Drops only databases whose name this script got from onDatabasePlanned.
import net from "node:net";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";

import { withBackend } from "../../projects/yaarian/scripts/e2e-backend.js";
import { dropIsolatedDatabase } from "../../projects/yaarian/scripts/phone-test-cleanup.js";

type Mode = "up" | "refuse" | "silent" | "cut-after-create" | "cut-after-drop";
const makeProxy = async () => {
  const state = { mode: "up" as Mode };
  const live = new Set<net.Socket>();
  const server = net.createServer((client) => {
    live.add(client);
    client.on("error", () => {});
    if (state.mode === "refuse") { client.destroy(); return; }
    if (state.mode === "silent") return;
    const upstream = net.connect(5432, "127.0.0.1");
    upstream.on("error", () => client.destroy());
    let cut = false;
    client.on("data", (d) => {
      const text = d.toString("latin1");
      if ((state.mode === "cut-after-create" && text.includes("CREATE DATABASE")) || (state.mode === "cut-after-drop" && text.includes("DROP DATABASE"))) cut = true;
      upstream.write(d);
    });
    upstream.on("data", (d) => { if (cut) client.destroy(); else client.write(d); });
    client.on("close", () => upstream.end());
    upstream.on("close", () => client.destroy());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { state, live, server, port: (server.address() as net.AddressInfo).port };
};

const root = "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres"; // pragma: allowlist secret
const watcher = new Client({ connectionString: root });
await watcher.connect();
const exists = async (name: string) => (await watcher.query("SELECT 1 FROM pg_database WHERE datname = $1", [name])).rowCount === 1;
process.on("uncaughtException", (e) => { console.log("UNCAUGHT", e.message); process.exitCode = 3; });

const scenario = async (label: string, during: Mode, opts: { start?: Mode; runFails?: boolean; back?: boolean }) => {
  const proxy = await makeProxy();
  proxy.state.mode = opts.start ?? "up";
  let db = ""; let pid = 0;
  const t0 = performance.now();
  const work = withBackend(async () => {
    if (opts.start === undefined) {
      proxy.state.mode = during;
      if (during === "refuse" || during === "silent") for (const s of proxy.live) s.destroy();
      await delay(50);
      if (opts.back) proxy.state.mode = "up";
    }
    if (opts.runFails) throw new Error("request answered 503");
  }, {
    onDatabasePlanned: (n) => { db = n; },
    onProcessStarted: (p) => { pid = p; },
    createAdminClient: (cs) => {
      const url = new URL(cs);
      url.port = String(proxy.port);
      return new Client({ connectionString: url.href, connectionTimeoutMillis: 2_500 });
    },
  }).then(() => "resolved" as const, (e: Error) => e);
  const outcome = await Promise.race([work, delay(25_000, "HANGS after 25 s" as const, { ref: false })]);
  await delay(300);
  const text = outcome instanceof Error ? [outcome.message, ...((outcome as AggregateError).errors ?? []).map(String)].join(" | ") : outcome;
  const left = await exists(db);
  console.log(JSON.stringify({ label, ms: Math.round(performance.now() - t0), caller: text.replaceAll(db, "<DB>"), databaseLeft: left, named: text.includes(db), childAlive: pid !== 0 && existsSync(`/proc/${pid}`) }));
  if (left) await dropIsolatedDatabase(db);
  if (await exists(db)) console.log("STILL THERE", db);
  for (const s of proxy.live) s.destroy();
  proxy.server.close();
};

await scenario("no outage", "up", {});
await scenario("outage, back before the clean-up, run good", "refuse", { back: true });
await scenario("outage, back before the clean-up, run fails", "refuse", { back: true, runFails: true });
await scenario("outage stays, run good", "refuse", {});
await scenario("outage stays, run fails", "refuse", { runFails: true });
await scenario("outage stays, server silent, run fails", "silent", { runFails: true });
await scenario("connection lost while DROP runs, run fails", "cut-after-drop", { runFails: true });
await scenario("connection lost while CREATE runs", "up", { start: "cut-after-create" });
await watcher.end();
