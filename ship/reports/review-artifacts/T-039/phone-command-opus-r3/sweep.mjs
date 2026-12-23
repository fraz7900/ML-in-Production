// Fresh Opus, round 3. From the worktree root: node data/phone-command-opus-r3/sweep.mjs
// Stand-ins only. The REAL withBackend runs, with a stand-in database client and a stand-in spawn.
// One event (Ctrl-C, unwritable note, one failed write, crash) is placed at EVERY wait of a whole run.
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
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
    env: {}, print: (l) => lines.push(l), nowMs: () => 100_000,
    readProcessStartTime: () => "1", processExists: () => false, killProcess: () => true, sleep: async () => {},
    dropDatabase: async (n) => { await step(`drop ${n}`); world.db = null; },
    resolveAdb: () => "adb",
    execAdb: async (_a, args) => {
      const w = args.join(" "), s = args[1];
      const acts = / install |am start|am force-stop/.test(w);
      if (acts) acted.add(s);
      await step(w);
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
      await withBackend(cb, {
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
          server = createServer((_q, res) => { res.setHeader("content-type", "application/json"); res.end(r.health); });
          server.listen(Number(env.PORT), "127.0.0.1");
          child.kill = () => { server.close(); server.closeAllConnections(); world.backend = false; child.exitCode = 0; setImmediate(() => child.emit("exit", 0)); return true; };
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
const cleaning = (what) => /^(DROP|drop|metro stop|livekit stop)|--remove/.test(what);

for (const installed of [true, false]) {
  const plain = rig(installed);
  const code = await run(START, plain.deps);
  const n = plain.ops.length;
  const lastSetup = plain.ops.indexOf("measure") + 1;
  console.log(`\n=== app ${installed ? "installed" : "missing"}: plain run ends ${code}, ${n} waits, ${plain.writes} note accesses; clean: ${plain.ports.size === 0 && !plain.world.db}`);
  if (lastSetup === 0) { console.log(plain.lines.join("\n")); process.exit(1); }

  for (const event of ["Ctrl-C", "note stays unwritable"]) {
    const begunAfter = [], left = [], unsaid = [], codes = new Set();
    for (let i = 1; i <= lastSetup; i++) {
      const r = rig(installed);
      let cut = -1;
      r.at = (_w, k) => { if (k === i) { cut = r.ops.length; event === "Ctrl-C" ? r.interrupt() : r.breakNote(); } };
      codes.add(await run(START, r.deps));
      for (const op of r.ops.slice(cut)) if (BEGIN.test(op)) begunAfter.push(`${r.ops[i - 1]}  ->  ${op}`);
      if (r.ports.size || r.world.db || r.world.backend || r.world.metro || r.world.lk) left.push(r.ops[i - 1]);
      const stopsWithoutAct = r.ops.filter((o) => o.includes("force-stop")).length > 0 && !r.ops.some((o) => / install |am start/.test(o)) && !r.ops.slice(0, i).some((o) => o.includes("force-stop"));
      if (stopsWithoutAct) unsaid.push(`force-stop without an act: ${r.ops[i - 1]}`);
      r.mendNote(); r.at = () => {};
      const again = await run({ mode: "stop" }, { ...Object.fromEntries(Object.entries(r.deps)), notePath: r.path, readProcessStartTime: () => null });
      if (again !== 0) unsaid.push(`--stop afterwards ${again}: ${r.ops[i - 1]}`);
    }
    console.log(`${event} at each of ${lastSetup} waits; exit codes ${[...codes]}\n  begun after it: ${JSON.stringify([...new Set(begunAfter)], null, 1)}\n  left behind: ${JSON.stringify(left)}\n  other: ${JSON.stringify([...new Set(unsaid)])}`);
  }

  { // A crash at every wait: is everything that exists in the note on disk?
    const r = rig(installed), gaps = [];
    r.live = true;
    r.at = (w) => { if (w === "measure") r.live = false; if (r.live) for (const u of r.unsaid()) gaps.push(`${w}: ${u}`); };
    await run(START, r.deps);
    console.log(`crash at each wait, not in the note: ${JSON.stringify(gaps)}`);
  }

  { // Exactly the k-th note access fails; then the ordinary end and, if the note is open, --stop.
    const odd = [];
    for (let k = 2; k <= plain.writes; k++) {
      const r = rig(installed), gaps = [];
      r.failWrite = k; r.live = true;
      r.at = (w) => { if (w === "measure" || cleaning(w)) r.live = false; if (r.live) for (const u of r.unsaid()) gaps.push(`${w}: ${u}`); };
      const c = await run(START, r.deps);
      const open = r.disk().stopped !== true;
      const before = r.ops.length;
      if (gaps.length) odd.push(`write ${k}: exists but not noted: ${[...new Set(gaps)].slice(0, 2).join(" | ")}`);
      if (r.ports.size || r.world.db) odd.push(`write ${k}: left`);
      if (open) {
        const s = await run({ mode: "stop" }, { ...Object.fromEntries(Object.entries(r.deps)), notePath: r.path, readProcessStartTime: () => null });
        const touched = r.ops.slice(before).filter((o) => /force-stop|--remove/.test(o));
        if (s !== 0 || touched.length) odd.push(`write ${k}: run ${c}, --stop ${s}, touched ${touched}`);
      }
    }
    console.log(`one failed write at each of ${plain.writes} accesses: ${JSON.stringify(odd, null, 1)}`);
  }
}
console.log(existsSync(dir) ? "\nend" : "");
process.exit(0);
