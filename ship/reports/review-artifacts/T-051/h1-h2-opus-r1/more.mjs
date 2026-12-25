// node more.mjs <step>: two faults of ready.ts that its tests do not notice, with their harm; and what dropping a database costs.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect, createServer } from "node:net";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pg = createRequire(join(here, "../../projects/yaarian/package.json"))("pg");
const backend = join(here, "img2/app/services/backend");
const url = (db, port = 5432) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:${port}/${db}`; // pragma: allowlist secret
const variant = (name, file, from, to) => {
  const dir = join(backend, `dist-${name}`);
  if (!existsSync(dir)) cpSync(join(backend, "dist"), dir, { recursive: true });
  const text = readFileSync(join(backend, "dist", file), "utf8");
  if (!text.includes(from)) throw new Error(`not found: ${from}`);
  writeFileSync(join(dir, file), text.replace(from, to));
  return join(dir, "index.js");
};
async function withDb(run) {
  const name = `yaarian_probe_${randomBytes(12).toString("hex")}`;
  const admin = new pg.Client({ connectionString: url("postgres") });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  try { await run(name, admin); } finally { await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`); await admin.end(); }
}
// Old connections fall silent for good; new ones work (a lost route, a restarted middle box).
async function hole() {
  let sockets = [];
  const server = createServer((client) => {
    const up = connect(5432, "127.0.0.1");
    for (const [a, b] of [[client, up], [up, client]]) { a.pipe(b); a.on("error", () => {}).on("close", () => b.destroy()); }
    sockets.push(client, up);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return { port: server.address().port, swallow() { for (const s of sockets) { s.unpipe(); s.pause(); } sockets = []; }, close: () => server.close() };
}
async function boot(index, name, dbPort) {
  const s = createServer().listen(0, "127.0.0.1"); await once(s, "listening");
  const { port } = s.address(); s.close(); await once(s, "close");
  const child = spawn(process.execPath, [index], { cwd: here, stdio: "ignore", env: { DEPLOY_ENV: "development", DATABASE_URL: url(name, dbPort),
    REDIS_URL: "redis://127.0.0.1:6379/9", PORT: String(port) } });
  const get = (path) => fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(5000) }).then((r) => r.status, () => 0);
  for (let i = 0; i < 100 && (await get("/healthz")) !== 200; i++) await delay(100);
  return { child, get };
}
async function stop(child) {
  const t = performance.now(); const gone = once(child, "exit"); child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 20_000); const [code, signal] = await gone; clearTimeout(timer);
  return [code, signal, `${Math.round(performance.now() - t)} ms`];
}
const steps = {
  async hole() {
    const noTimeouts = variant("noTimeouts", "ready.js", "statement_timeout: READY_LIMIT_MS, query_timeout: READY_LIMIT_MS,", "");
    await Promise.all([["as is", join(backend, "dist/index.js")], ["fault noTimeouts", noTimeouts]].map(([label, index]) => withDb(async (name) => {
      const proxy = await hole();
      const { child, get } = await boot(index, name, proxy.port);
      const answers = [await get("/readyz")];
      proxy.swallow();
      for (let i = 0; i < 12; i++) { await delay(1_100); answers.push(await get("/readyz")); }
      console.log("hole", label, answers.join(" "));
      child.kill("SIGKILL"); proxy.close();
    })));
  },
  async end() {
    const never = variant("neverClosed", "app.js", "await readyPool.end();", "");
    await Promise.all([["as is", join(backend, "dist/index.js")], ["fault poolNeverClosed", never]].map(([label, index]) => withDb(async (name) => {
      const { child, get } = await boot(index, name, 5432);
      const ready = await get("/readyz");
      console.log("end", label, ready, "SIGTERM", await stop(child));
    })));
  },
  async drop() {
    const admin = new pg.Client({ connectionString: url("postgres") });
    await admin.connect();
    const timed = async (sql) => { const t = performance.now(); await admin.query(sql); return Math.round(performance.now() - t); };
    await withDb(async (busy) => {
      const writer = new pg.Client({ connectionString: url(busy) });
      await writer.connect();
      for (const megabytes of [0, 40, 40]) {
        const name = `yaarian_probe_${randomBytes(12).toString("hex")}`;
        const created = await timed(`CREATE DATABASE "${name}"`);
        if (megabytes) await writer.query(`CREATE TABLE t_${randomBytes(4).toString("hex")} AS SELECT repeat('x', 1000) FROM generate_series(1, ${megabytes * 1000})`);
        console.log("drop", { dirtyMegabytesOfOTHERdatabase: megabytes, createMs: created, dropMs: await timed(`DROP DATABASE "${name}"`) });
      }
      const { rows } = await admin.query("SELECT current_setting('server_version') v");
      console.log(rows[0]);
      await writer.end();
    });
    await admin.end();
  },
};
await steps[process.argv[2]]();
