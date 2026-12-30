// T-051 H9a review probes. Runs the built command (dist/staff/waiting.js) in many broken surroundings.
// Usage, from services/backend: DATABASE_URL=... YAARIAN_TEST_DATABASE=yaarian_t051h9a_o_test tsx <this file>
import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import net from "node:net";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend";
const LIMIT_MS = 12_000;

interface Ran { code: number | null; signal: string | null; ms: number; out: string; err: string; hung: boolean }
interface How { args?: string[]; entry?: string; stdout?: "pipe" | number; stderr?: "pipe" | number; closeOut?: boolean; signalAfter?: number }
function run(env: Record<string, string>, how: How = {}): Promise<Ran> {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [how.entry ?? "dist/staff/waiting.js", ...how.args ?? []],
      { cwd: BACKEND, env: { PATH: process.env.PATH!, ...env }, stdio: ["ignore", how.stdout ?? "pipe", how.stderr ?? "pipe"] });
    let out = ""; let err = ""; let hung = false;
    if (how.closeOut) child.stdout!.destroy(); else child.stdout?.on("data", (d) => { out += d; });
    child.stderr?.on("data", (d) => { err += d; });
    const kill = setTimeout(() => { hung = true; child.kill("SIGKILL"); }, LIMIT_MS);
    if (how.signalAfter) setTimeout(() => child.kill("SIGTERM"), how.signalAfter);
    child.on("close", (code, signal) => { clearTimeout(kill); resolve({ code, signal, ms: Date.now() - started, out, err, hung }); });
  });
}

async function main() {
  const { isolatedDatabase } = await import(`${BACKEND}/src/test-db.ts`);
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);

  // A proxy that, once the client has sent `trigger`, cuts both sides or goes silent (nothing forwarded, nothing closed).
  const proxy = (trigger: string | undefined, act: "cut" | "stall") => new Promise<{ url: string; close: () => void }>((resolve) => {
    const sockets: net.Socket[] = [];
    const server = net.createServer({ allowHalfOpen: true }, (client) => {
      sockets.push(client);
      client.on("error", () => undefined);
      if (trigger === undefined) { if (act === "cut") client.destroy(); else client.resume(); return; }
      const up = net.connect(Number(url.port), url.hostname);
      sockets.push(up);
      up.on("error", () => undefined);
      let done = false;
      client.on("data", (data) => {
        if (done) return;
        const hit = trigger === "TERMINATE" ? data[0] === 0x58 : data.includes(trigger);
        if (hit) { done = true; if (act === "cut") { client.destroy(); up.destroy(); } return; }
        up.write(data);
      });
      up.on("data", (data) => { if (!done) client.write(data); });
      up.on("close", () => { if (!done) client.destroy(); });
      client.on("close", () => up.destroy());
    });
    server.listen(0, "127.0.0.1", () => {
      const to = new URL(url.href);
      to.port = String((server.address() as net.AddressInfo).port);
      resolve({ url: to.href, close: () => { sockets.forEach((s) => s.destroy()); server.close(); } });
    });
  });

  const env = (DATABASE_URL = url.href, more: Record<string, string> = {}) => ({ DEPLOY_ENV: "test", DATABASE_URL, ...more });
  const altered = (change: (u: URL) => void) => { const u = new URL(url.href); change(u); return u.href; };
  const show = (name: string, r: Ran) => console.log(`${name.padEnd(28)} exit=${r.code} signal=${r.signal} ${r.ms}ms hung=${r.hung} `
    + `out=${JSON.stringify(r.out)} err=${JSON.stringify(r.err.slice(0, 330))}`);

  try {
    const cases: [string, () => Promise<Ran>][] = [
      ["plain, none", () => run(env())],
      ["no extension", () => run(env(), { entry: "dist/staff/waiting" })],
      ["stdout /dev/full, none", () => run(env(), { stdout: openSync("/dev/full", "w") })],
      ["stdout reader gone, none", () => run(env(), { closeOut: true })],
      ["stderr /dev/full, usage", () => run(env(), { args: ["x"], stderr: openSync("/dev/full", "w") })],
      ["wrong password", () => run(env(altered((u) => { u.password = "MARKED"; })))],
      ["wrong role", () => run(env(altered((u) => { u.username = "marked_role"; })))],
      ["wrong database", () => run(env(altered((u) => { u.pathname = "/marked_db"; })))],
      ["unknown host", () => run(env(altered((u) => { u.hostname = "marked.invalid"; })))],
      ["sslmode=require", () => run(env(altered((u) => { u.searchParams.set("sslmode", "require"); })))],
      ["sslmode=no-verify", () => run(env(altered((u) => { u.searchParams.set("sslmode", "no-verify"); })))],
      ["sslrootcert missing file", () => run(env(altered((u) => { u.searchParams.set("sslrootcert", "/marked/ca.pem"); })))],
      ["empty STAFF_ACCOUNT", () => run(env(undefined, { STAFF_ACCOUNT: "" }))],
    ];
    for (const act of ["cut", "stall"] as const) {
      for (const trigger of [undefined, "user\0", "BEGIN", "set_config", "READ ONLY", "FROM reports", "COMMIT", "TERMINATE"]) {
        cases.push([`${act} at ${trigger?.replace("\0", "") ?? "accept"}`, async () => {
          const p = await proxy(trigger, act);
          try { return await run(env(p.url)); } finally { p.close(); }
        }]);
      }
    }
    // Four at a time: quick, and not so many that the times mean nothing.
    const queue = [...cases];
    const results = new Map<string, Ran>();
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) results.set(next[0], await next[1]());
    }));
    for (const [name] of cases) show(name, results.get(name)!);

    // With the table held: the plain wait, and SIGTERM in the wait.
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN; LOCK TABLE reports IN ACCESS EXCLUSIVE MODE");
      const [held, term] = await Promise.all([run(env()), run(env(), { signalAfter: 1_000 })]);
      show("held lock", held);
      show("held lock, SIGTERM", term);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    await db.pool.query("ALTER TABLE reports RENAME COLUMN opened_at TO opened_away");
    show("older database", await run(env()));
  } finally {
    await db.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
