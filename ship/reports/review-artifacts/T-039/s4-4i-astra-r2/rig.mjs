// Adapted from phone-command-opus-r3/sweep.mjs. In-memory sockets for deterministic failure ordering.
// No real ports, services or devices. Real lock checked separately.
import net from 'node:net';
import {syncBuiltinESMExports} from 'node:module';
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync } from "node:fs";
const held=new Set();
net.createServer = () => {
 const e=new EventEmitter();
 e.listen=name=>{ if(name===45972) return queueMicrotask(()=>e.emit('error',{code:'EADDRINUSE'}));
 if(name===0||name===45973) return queueMicrotask(()=>e.emit('listening'));
 if(held.has(name)) queueMicrotask(()=>e.emit('error',{code:'EADDRINUSE'}));
 else {held.add(name); e.name=name;queueMicrotask(()=>e.cb());} };
 const listen=e.listen; e.listen=(name,cb)=>{e.cb=cb; listen(name)};
 e.address=()=>({port:45971}); e.unref=()=>{}; e.close=cb=>{held.delete(e.name);cb()};
 return e;
};
syncBuiltinESMExports();
globalThis.fetch=async()=>new Response('{"ok":true}',{headers:{'content-type':'application/json'}});
if(process.env.YAARIAN_E2E_BASE_URL!==undefined)throw Error('external backend');
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const dir = mkdtempSync(fileURLToPath(new URL("./sweep-", import.meta.url)));
Object.assign(process.env, { TMPDIR: dir, TSX_DISABLE_CACHE: "1", PHONE_TEST_LOCK_FILE: join(dir, "lock"), PHONE_TEST_OWNER_FILE: join(dir, "owner") });
const scripts = "../../projects/yaarian/scripts/";
const { register } = await import("../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs");
register();
const { runPhoneCallTest: run } = await import(`${scripts}phone-call-test.ts`);
const { withBackend } = await import(`${scripts}e2e-backend.ts`);
const { readRunNote } = await import(`${scripts}phone-test-cleanup.ts`);
const { phoneFingerprint } = await import(`${scripts}phone-test-phones.ts`);
const PKG = "com.anonymous.yaarian";
const START = { mode: "run", proof: "b", apkPath: "fake.apk" };
const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", code: 0 });
const BEGIN = /^(CREATE|spawn backend|metro start|livekit start)|--no-rebind| install |am start/;

function rig(installed) {
  const path = join(mkdtempSync(join(dir, "run-")), "note.json");
  const ops = [], lines = [], hooks = new Set(), ports = new Map(), acted = new Set();
  const world = { db: null, backend: false, metro: false, lk: false };
  const r = { path, ops, lines, ports, acted, world, at: () => {}, writes: 0, failWrite: 0 };
  const step = async (what) => { ops.push(what); await r.at(what, ops.length); };
  let broken = false;
  r.breakNote = () => { broken = true; };
  r.mendNote = () => { broken = false; };
  r.interrupt = () => hooks.forEach((h) => h());
  const deps = {
    lockName:"astra1761-"+process.pid, env: {}, print: (l) => lines.push(l), nowMs: () => 100_000,
    readProcessStartTime: () => "1", processExists: () => false, killProcess: () => true, sleep: async () => {},
    dropDatabase: async (n) => { await step(`drop ${n}`); world.db = null; },
    resolveAdb: () => "adb",
    execAdb: async (_a, args) => {
      const w = args.join(" "), s = args[1];
      const acts = / install |am start|am force-stop/.test(w);
      if (w.includes("am start")) acted.add(s);
      if (w.includes("am force-stop")) acted.delete(s);
      await step(w); if(r.reply){const answer=await r.reply(w);if(answer)return answer;}
      if (w === "devices") return ok("FAKE_ONE\tdevice\nFAKE_TWO\tdevice\n");
      if (w.includes("date +%s")) return ok("100\n");
      if (w.includes("pm list")) return ok(installed ? `package:${PKG}\n` : "");
      if (w.includes("--list")) return ok([...ports].filter(([k]) => k.startsWith(s)).map(([k, h]) => `UsbFfs ${k.split(" ")[1]} ${h}`).join("\n"));
      if (w.includes("--no-rebind")) ports.set(`${s} ${args.at(-2)}`, args.at(-1));
      if (w.includes("--remove")) ports.delete(`${s} ${args.at(-1)}`);
      return ok("34\n");
    },
    execLiveKit: async (c) => { await step(`livekit ${c}`); world.lk = c === "start"; return ok(); },
    checkPort: async (p) => { await step(`look at port ${p}`); return p !== 8081; },
    runWithBackend: async (cb, o) => {
      let server;
      await withBackend(async url=>{await step("healthy");return cb(url)}, {
        ...o,
        createAdminClient: () => ({
          connect: () => step("connect to Postgres"),
          query: async (sql) => { if (sql.startsWith("CREATE")) world.db = sql.split('"')[1]; await step(sql); if (sql.startsWith("DROP")) world.db = null; },
          end: async () => {},
        }),
        spawnImpl: (_exe, _args, { env }) => {
          ops.push("spawn backend"); world.backend = true;
          const child = new EventEmitter();
          Object.assign(child, { pid: 4242, exitCode: null, signalCode: null });
          child.kill = () => { world.backend = false; child.exitCode = 0; setImmediate(() => child.emit("exit", 0)); return true; };
          return child;
        },
      });
    },
    startMetro: async (o) => { world.metro = true; o.onProcessStarted?.(5000); await step("metro start"); return { pid: 5000, port: 8081, stop: async () => { await step("metro stop"); world.metro = false; } }; },
    fileExists: () => true, readFileSha256: async () => { await step("read the APK"); return "hash"; }, expectedApkSha256: "hash",
    measureStep: async () => { await step("measure"); return "not_measured"; },
    onSigint: (h) => { hooks.add(h); return () => hooks.delete(h); },
  };
  Object.defineProperty(deps, "notePath", { enumerable: true, get() {
    r.writes++;
    return broken || r.writes === r.failWrite ? join(fileURLToPath(import.meta.url), "below-a-file") : path;
  } });
  r.deps = deps;
  r.health = '{"ok":true}';
  r.disk = () => { const n = readRunNote(path); return n.status === "ok" ? n.note : {}; };
  /** What exists in the world but not in the note on disk: a crash now would leave it behind unsaid. */
  r.unsaid = () => {
    const n = r.disk(), out = [];
    if (world.db && n.database !== world.db) out.push("database");
    if (world.lk && !n.livekitStarted) out.push("livekit");
    const of = (s) => n.phones?.find((p) => p.fingerprint === phoneFingerprint(n.phoneSalt ?? "", s));
    for (const [k, h] of ports) { const [s, p] = k.split(" "); if (!of(s)?.reversePorts.some((x) => `tcp:${x.phonePort}` === p && `tcp:${x.hostPort}` === h)) out.push(k); }
    for (const s of acted) if (r.live && !of(s)?.appOpened) out.push(`app ${s}`);
    return out;
  };
  return r;
}

export {rig,run,START,ok,BEGIN,dir,phoneFingerprint,readRunNote};
