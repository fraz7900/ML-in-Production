// Fresh Opus, S4.4i. Stand-ins only: no phone, adb, Docker, Metro, LiveKit or database is reached.
// The REAL withBackend runs with a stand-in database client and a stand-in spawn.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

export const dir = fs.mkdtempSync(fileURLToPath(new URL("./w-", import.meta.url)));
Object.assign(process.env, { TMPDIR: dir, TSX_DISABLE_CACHE: "1", PHONE_TEST_LOCK_FILE: join(dir, "lock"), PHONE_TEST_OWNER_FILE: join(dir, "owner") });
delete process.env.YAARIAN_E2E_BASE_URL;

/** Every write of a note ends in a rename; `rename.fail(path)` true makes that write fail. */
export const rename = { fail: () => false };
const realRename = fs.renameSync;
fs.renameSync = (from, to) => {
  if (rename.fail(String(to))) throw Object.assign(new Error("ENOSPC: no space"), { code: "ENOSPC" });
  return realRename(from, to);
};
syncBuiltinESMExports();

const scripts = process.env.SCRIPTS_DIR ?? "../../projects/yaarian/scripts/";
const { register } = await import("../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs");
register();
export const main = await import(`${scripts}phone-call-test.ts`);
export const phonesMod = await import(`${scripts}phone-test-phones.ts`);
export const cleanup = await import(`${scripts}phone-test-cleanup.ts`);
const { withBackend } = await import(`${scripts}e2e-backend.ts`);
export const run = main.runPhoneCallTest;
export const START = { mode: "run", proof: "b", apkPath: "fake.apk" };
export const STOP = { mode: "stop" };
export const PKG = "com.anonymous.yaarian";
export const ok = (stdout = "", stderr = "") => ({ ok: true, stdout, stderr, code: 0 });
export const bad = (stderr = "error: closed", code = 1) => ({ ok: false, stdout: "", stderr, code });
export const show = (name, value) => console.log(`\n## ${name}\n${typeof value === "string" ? value : JSON.stringify(value, null, 1)}`);

let count = 0;
export function rig({ installed = true, world, lockName } = {}) {
  const folder = fs.mkdtempSync(join(dir, "run-"));
  const path = join(folder, "note.json");
  const r = {
    path, folder, ops: [], lines: [], hooks: new Set(), at: () => undefined, writes: 0, dead: false,
    // What exists outside of the command. Two rigs can share it.
    world: world ?? { ports: new Map(), open: new Set(), db: new Set(), backend: false, metro: false, lk: null, foreign: new Set(), foreignApp: new Set(), hits: [] },
  };
  const w = r.world;
  const step = async (what) => { r.ops.push(what); return r.at(what, r.ops.length); };
  r.interrupt = () => [...r.hooks].forEach((h) => h());
  r.effect = (args) => {
    const s = args[1], words = args.join(" ");
    if (words.includes("--no-rebind")) {
      const key = `${s} ${args.at(-2)}`;
      if (w.ports.has(key)) return bad("adb: error: cannot rebind existing socket\n");
      w.ports.set(key, args.at(-1));
    } else if (words.includes("--remove")) {
      const key = `${s} ${args.at(-1)}`;
      if (!w.ports.delete(key)) return bad(`adb: error: listener '${args.at(-1)}' not found\n`);
      if (w.foreign.delete(key)) w.hits.push(words);
    } else if (words.includes("pidof")) return w.open.has(s) ? ok("4711\n") : bad("");
    else if (words.includes("am force-stop")) { w.open.delete(s); if (w.foreignApp.delete(s)) w.hits.push(words); }
    else if (words.includes("am start")) { w.open.add(s); return ok("Starting: Intent\n"); }
    return ok("34\n");
  };
  r.deps = {
    notePath: path, lockName: lockName ?? `opus-1741-${process.pid}-${count++}`, env: {}, adbWaitMs: 50,
    print: (l) => r.lines.push(l), nowMs: () => 100_000,
    readProcessStartTime: () => (r.dead ? null : "1"), processExists: () => false, killProcess: () => true, sleep: async () => {},
    dropDatabase: async (n) => { await step(`drop ${n}`); w.db.delete(n); },
    resolveAdb: () => "adb",
    execAdb: async (_a, args) => {
      const words = args.join(" "), s = args[1];
      const first = await step(words);
      if (first) return first;
      if (words === "devices") return ok("FAKE_ONE\tdevice\nFAKE_TWO\tdevice\n");
      if (words.includes("date +%s")) return ok("100\n");
      if (words.includes("pm list")) return ok(installed ? `package:${PKG}\n` : "");
      if (words.includes("--list")) return ok([...w.ports].filter(([k]) => k.startsWith(s)).map(([k, h]) => `UsbFfs ${k.split(" ")[1]} ${h}`).join("\n"));
      return r.effect(args);
    },
    execLiveKit: async (c, _signal, owner) => {
      const first = await step(`livekit ${c}`);
      if (first) return first;
      if (c === "start") { if (w.lk) return bad("Already running", 3); w.lk = owner; return ok(); }
      if (w.lk && w.lk !== owner) return ok("Nothing of this run is running; the LiveKit that runs now is not recognised as its own and was not changed.\n");
      const was = w.lk; w.lk = null;
      return ok(was ? "Stopped container x\n" : "Nothing runs.\n");
    },
    checkPort: async (p) => { await step(`look at port ${p}`); return p !== 8081; },
    runWithBackend: async (cb, o) => {
      let server;
      await withBackend(cb, {
        ...o,
        createAdminClient: () => ({
          connect: () => step("connect to Postgres"),
          query: async (sql) => {
            const name = sql.split('"')[1];
            if (sql.startsWith("CREATE")) w.db.add(name);
            await step(sql);
            if (sql.startsWith("DROP")) w.db.delete(name);
          },
          end: async () => {},
        }),
        spawnImpl: (_e, _a, { env }) => {
          r.ops.push("spawn backend"); w.backend = true;
          const child = new EventEmitter();
          Object.assign(child, { pid: 4242, exitCode: null, signalCode: null });
          server = createServer((_q, res) => { res.setHeader("content-type", "application/json"); res.end('{"ok":true}'); });
          server.listen(Number(env.PORT), "127.0.0.1");
          child.kill = () => { server.close(); server.closeAllConnections(); w.backend = false; child.exitCode = 0; setImmediate(() => child.emit("exit", 0)); return true; };
          return child;
        },
      });
    },
    startMetro: async (o) => { w.metro = true; o.onProcessStarted?.(5000); await step("metro start"); return { pid: 5000, port: 8081, stop: async () => { await step("metro stop"); w.metro = false; } }; },
    fileExists: () => true, readFileSha256: async () => { await step("read the APK"); return "hash"; }, expectedApkSha256: "hash",
    measureStep: async () => { await step("measure"); return "not_measured"; },
    onSigint: (h) => { r.hooks.add(h); return () => r.hooks.delete(h); },
  };
  r.note = () => { const n = cleanup.readRunNote(path); return n.status === "ok" ? n.note : { status: n.status }; };
  /** What is still there and not put there by somebody else. */
  r.left = () => [
    ...[...w.ports.keys()].filter((k) => !w.foreign.has(k)), ...[...w.open].map((s) => `app open ${s}`), ...[...w.db].map(() => "database"),
    ...(w.backend ? ["backend"] : []), ...(w.metro ? ["metro"] : []), ...(w.lk ? ["livekit"] : []),
  ];
  r.stop = async () => { r.dead = true; w.metro = false; w.backend = false; return run(STOP, r.deps); };
  return r;
}
