// node boot.mjs <step>...: starts BUILT servers with node alone on a database of its own, through forwarders that can stall.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { connect, createServer } from "node:net";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pg = createRequire(join(here, "../../projects/yaarian/package.json"))("pg");
const dist = {
  image: join(here, "img2/app/services/backend/dist/index.js"),
  h1: join(here, "h1/projects/yaarian/services/backend/dist/index.js"),
  merged: join(here, "merged/projects/yaarian/services/backend/dist/index.js"),
};
const url = (db, port = 5432) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:${port}/${db}`; // pragma: allowlist secret
const empty = join(here, "empty");
mkdirSync(empty, { recursive: true });
const seen = [];
const say = (...a) => { seen.push(a); console.log(...a); };

async function forwarder(target) {
  const pairs = new Set();
  let silent = false;
  let refuse = false;
  let total = 0;
  const server = createServer((client) => {
    if (refuse) { client.destroy(); return; }
    total++;
    const up = connect(target, "127.0.0.1");
    const pair = [client, up];
    pairs.add(pair);
    for (const [a, b] of [[client, up], [up, client]]) {
      a.pipe(b);
      a.on("error", () => {}).on("close", () => { b.destroy(); pairs.delete(pair); });
      if (silent) a.pause();
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return { port: server.address().port, total: () => total, open: () => pairs.size,
    stall(on) { silent = on; for (const p of pairs) for (const s of p) on ? s.pause() : s.resume(); },
    cut(on) { refuse = on; if (on) for (const p of pairs) for (const s of p) s.destroy(); },
    refuse(on) { refuse = on; },
    close() { server.close(); for (const p of pairs) for (const s of p) s.destroy(); } };
}
async function freePort() {
  const s = createServer().listen(0, "127.0.0.1"); await once(s, "listening");
  const { port } = s.address(); s.close(); await once(s, "close"); return port;
}
async function withDb(run) {
  const name = `yaarian_probe_${randomBytes(12).toString("hex")}`;
  const admin = new pg.Client({ connectionString: url("postgres") });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  try { await run(name, admin); } finally {
    await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`); // only the one made above
    await admin.end();
  }
}
function start(which, name, port, dbPort, redisPort = 6379, pid1 = false, extra = {}) {
  const [cmd, args] = pid1 ? ["unshare", ["-Urpf", "--mount-proc", "--kill-child", process.execPath, dist[which]]] : [process.execPath, [dist[which]]];
  const child = spawn(cmd, args, { cwd: empty, stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, NODE_ENV: "production",
    DEPLOY_ENV: "development", DATABASE_URL: url(name, dbPort), REDIS_URL: `redis://127.0.0.1:${redisPort}/9`, PORT: String(port), ...extra } });
  const log = [];
  child.stdout.on("data", (d) => log.push(...String(d).trim().split("\n")));
  child.stderr.on("data", (d) => log.push(`ERR ${String(d).trim()}`));
  return { child, log };
}
const get = async (port, path) => {
  const t = performance.now();
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(8000) }).then(async (r) => [r.status, await r.text()], (e) => [e.cause?.code ?? e.name]);
  return [...r, `${Math.round(performance.now() - t)} ms`];
};
async function up(port, child) {
  for (let i = 0; i < 150 && child.exitCode === null; i++) { if ((await get(port, "/healthz"))[0] === 200) return true; await delay(100); }
  return false;
}
// The innermost node of an unshare child, found through /proc.
async function inner(child) {
  const { readFile } = await import("node:fs/promises");
  const kids = (await readFile(`/proc/${child.pid}/task/${child.pid}/children`, "utf8")).trim().split(" ").filter(Boolean);
  return Number(kids[0]);
}
async function stop(child, limit = 20_000, signalPid) {
  const t = performance.now();
  if (child.exitCode !== null || child.signalCode !== null) return ["already gone", child.exitCode, child.signalCode];
  const gone = once(child, "exit");
  if (signalPid) process.kill(signalPid, "SIGTERM"); else child.kill("SIGTERM");
  const r = await Promise.race([gone, delay(limit, ["still running"], { ref: false })]);
  if (r[0] === "still running") { signalPid ? process.kill(signalPid, "SIGKILL") : child.kill("SIGKILL"); await gone; }
  return [...r, `${Math.round(performance.now() - t)} ms`];
}
const register = (port) => fetch(`http://127.0.0.1:${port}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify(globalThis.registerBody()) }).then(async (r) => [r.status, (await r.text()).slice(0, 60)], (e) => [e.cause?.code ?? e.name]);
globalThis.registerBody = () => ({ installId: crypto.randomUUID(), clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
  handle: `probe_${randomBytes(5).toString("hex").replace(/\d/g, (d) => "ghijklmnop"[Number(d)])}` });

const steps = {
  // Is the assembled final stage enough; as PID 1; closes on SIGTERM.
  async image(which = "image") {
    await withDb(async (name) => {
      const port = await freePort();
      const { child, log } = start(which, name, port, 5432, 6379, true);
      say(which, "as pid 1: up", await up(port, child), await get(port, "/readyz"), "register", await register(port));
      say(which, "SIGTERM to pid 1:", await stop(child, 15_000, await inner(child)), log);
    });
  },
  // SIGTERM while a migration waits: as an ordinary process and as PID 1.
  async early() {
    await Promise.all([false, true].map((pid1) => withDb(async (name) => {
      const holder = new pg.Client({ connectionString: url(name) });
      holder.on("error", () => {});
      await holder.connect();
      await holder.query("SELECT pg_advisory_lock(786195022)");
      const port = await freePort();
      const { child, log } = start("image", name, port, 5432, 6379, pid1);
      await delay(2_500);
      say("early", { pid1 }, "healthz while migrating:", await get(port, "/healthz"),
        "SIGTERM:", await stop(child, 20_000, pid1 ? await inner(child) : undefined), log);
      await holder.end();
    })));
  },
  // Postgres silent, then SIGTERM: H1 (without /readyz) beside the head.
  async hang() {
    await Promise.all(["h1", "image"].map((which) => withDb(async (name) => {
      const proxy = await forwarder(5432);
      const port = await freePort();
      const { child, log } = start(which, name, port, proxy.port);
      const ok = await up(port, child);
      if (which === "image") await get(port, "/readyz");
      proxy.stall(true);
      await delay(1_500);
      say("hang", which, ok, "readyz", which === "image" ? await get(port, "/readyz") : "-", "SIGTERM:", await stop(child, 25_000), log.slice(0, 6));
      proxy.close();
    })));
  },
  // A flood of looks while Postgres is silent, then cut, then back.
  async flood() {
    await withDb(async (name) => {
      const proxy = await forwarder(5432);
      const port = await freePort();
      const { child, log } = start("image", name, port, proxy.port);
      say("flood up", await up(port, child), await get(port, "/readyz"));
      const burst = async (label, ms) => {
        const before = proxy.total();
        const counts = {};
        let worst = 0;
        const end = performance.now() + ms;
        await Promise.all(Array.from({ length: 50 }, async () => {
          while (performance.now() < end) {
            const t = performance.now();
            const [status] = await get(port, "/readyz");
            worst = Math.max(worst, performance.now() - t);
            counts[status] = (counts[status] ?? 0) + 1;
          }
        }));
        const health = await get(port, "/healthz");
        say("flood", label, counts, "worst ms", Math.round(worst), "new connections of all pools", proxy.total() - before, "open", proxy.open(), "healthz", health);
      };
      await burst("good", 3_000);
      proxy.stall(true); await burst("silent", 6_000);
      proxy.stall(false); await delay(3_000); say("back", await get(port, "/readyz"));
      proxy.cut(true); await burst("cut", 4_000);
      proxy.cut(false); await delay(3_000); say("back", await get(port, "/readyz"), log.filter((l) => /ready/.test(l)));
      const memory = log.length; say("log lines", memory, [...new Set(log.map((l) => l.replace(/\d+/g, "n")))].slice(0, 12));
      say("stop", await stop(child));
      proxy.close();
    });
  },
  // Read-only database (as after a failover), and no NEW connection allowed while the open ones serve.
  async readonly() {
    await withDb(async (name, admin) => {
      const port = await freePort();
      const { child, log } = start("image", name, port, 5432);
      say("readonly up", await up(port, child), await get(port, "/readyz"), await register(port));
      await admin.query(`ALTER DATABASE "${name}" SET default_transaction_read_only = on`);
      await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1", [name]);
      await delay(2_500);
      say("readonly after", await get(port, "/readyz"), "register", await register(port), log.filter((l) => /ready/.test(l)));
      say("stop", await stop(child));
    });
  },
  // Redis silent and back, Redis gone and back.
  async redis() {
    await withDb(async (name) => {
      const proxy = await forwarder(6379);
      const port = await freePort();
      const { child, log } = start("image", name, port, 5432, proxy.port);
      say("redis up", await up(port, child), await get(port, "/readyz"));
      proxy.stall(true); await delay(1_100); say("silent", await get(port, "/readyz"));
      proxy.stall(false); await delay(3_000); say("back", await get(port, "/readyz"));
      proxy.cut(true); await delay(1_100); say("cut", await get(port, "/readyz"));
      proxy.cut(false); await delay(3_500); say("back", await get(port, "/readyz"), log.filter((l) => /ready/.test(l)));
      say("stop", await stop(child));
      proxy.close();
    });
  },
  merged: () => steps.image("merged"),
};
for (const step of process.argv.slice(2)) await steps[step]();
