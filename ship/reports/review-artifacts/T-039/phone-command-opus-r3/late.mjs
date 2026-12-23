// Fresh Opus, round 3. From the worktree root: node data/phone-command-opus-r3/late.mjs
// Stand-ins only: no phone, adb, Docker, Metro or LiveKit.
import { mkdtempSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const dir = mkdtempSync(fileURLToPath(new URL("./late-", import.meta.url)));
Object.assign(process.env, { TMPDIR: dir, TSX_DISABLE_CACHE: "1", PHONE_TEST_LOCK_FILE: join(dir, "lock"), PHONE_TEST_OWNER_FILE: join(dir, "owner") });
const scripts = "../../projects/yaarian/scripts/";
const { register } = await import("../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs");
register();
const { runPhoneCallTest: run, ADB_CLEANUP_TIMEOUT_MS } = await import(`${scripts}phone-call-test.ts`);
const { ADB_INSTALL_TIMEOUT_MS } = await import(`${scripts}phone-test-phones.ts`);
const { readRunNote } = await import(`${scripts}phone-test-cleanup.ts`);
const PKG = "com.anonymous.yaarian";
const START = { mode: "run", proof: "b", apkPath: "fake.apk" };
const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", code: 0 });
const show = (name, value) => console.log(`\n## ${name}\n${JSON.stringify(value, null, 1)}`);

function rig(on = () => {}) {
  const path = join(mkdtempSync(join(dir, "run-")), "note.json");
  const r = { path, ops: [], lines: [], ports: new Map(), hooks: new Set(), backendPort: 41000, on };
  r.effect = (args) => {
    const s = args[1], w = args.join(" ");
    if (w.includes("--no-rebind")) r.ports.set(`${s} ${args.at(-2)}`, args.at(-1));
    if (w.includes("--remove")) r.ports.delete(`${s} ${args.at(-1)}`);
  };
  r.deps = {
    notePath: path, env: {}, print: (l) => r.lines.push(l), nowMs: () => 100_000,
    readProcessStartTime: () => "1", processExists: () => false, killProcess: () => true, sleep: async () => {},
    dropDatabase: async () => {}, resolveAdb: () => "adb",
    execAdb: async (_a, args) => {
      const w = args.join(" ");
      r.ops.push(w);
      const first = await r.on(w, args);
      if (first) return first;
      if (w === "devices") return ok("FAKE_ONE\tdevice\nFAKE_TWO\tdevice\n");
      if (w.includes("date +%s")) return ok("100");
      if (w.includes("pm list")) return ok(`package:${PKG}\n`);
      if (w.includes("--list")) return ok([...r.ports].filter(([k]) => k.startsWith(args[1])).map(([k, h]) => `UsbFfs ${k.split(" ")[1]} ${h}`).join("\n"));
      r.effect(args);
      return ok("34");
    },
    execLiveKit: async () => ok(), checkPort: async (p) => p !== 8081,
    runWithBackend: async (cb) => cb(new URL(`http://127.0.0.1:${r.backendPort}`)),
    startMetro: async () => ({ pid: 5000, port: 8081, stop: async () => {} }),
    fileExists: () => true, readFileSha256: async () => "hash", expectedApkSha256: "hash",
    measureStep: async () => "not_measured",
    onSigint: (h) => { r.hooks.add(h); return () => r.hooks.delete(h); },
  };
  r.interrupt = () => r.hooks.forEach((h) => h());
  return r;
}

{ // L1: the removal is on its way when the time of its step is up, and lands in the next run.
  const r = rig();
  const timer = globalThis.setTimeout;
  let expire, land;
  globalThis.setTimeout = (fn, ms, ...rest) => { if (ms === ADB_CLEANUP_TIMEOUT_MS) expire = fn; return timer(fn, ms, ...rest); };
  r.on = (w, args) => {
    if (land || w !== "-s FAKE_ONE reverse --remove tcp:3000") return undefined;
    return new Promise((done) => { land = () => { r.effect(args); done(ok()); }; expire(); });
  };
  let first;
  try { first = await run(START, r.deps); } finally { globalThis.setTimeout = timer; }
  const said = r.lines.filter((l) => l.startsWith("Leftover"));
  const stop = await run({ mode: "stop" }, { ...r.deps, readProcessStartTime: () => null });
  r.backendPort = 42000;
  let before, after, note;
  r.deps.measureStep = async () => {
    before = r.ports.get("FAKE_ONE tcp:3000");
    land();
    await new Promise((d) => setImmediate(d));
    after = r.ports.get("FAKE_ONE tcp:3000") ?? "gone";
    note = readRunNote(r.path).note.phones[0].reversePorts.length;
    return "not_measured";
  };
  const next = await run(START, r.deps);
  show("L1 a late removal of the ended run lands in the next run", { first, said, stop, next, "mapping 3000 of the next run": { before, after }, "ports in its note": note });
}
{ // L2: Ctrl-C twice while an install waits for an answer on the phone.
  const r = rig();
  let finish, begun;
  const installing = new Promise((d) => (begun = d));
  r.on = (w) => {
    if (w.includes("pm list")) return ok();
    if (w.includes(" install ")) { begun(); return new Promise((d) => (finish = d)); }
    return undefined;
  };
  const running = run(START, r.deps);
  await installing;
  r.interrupt(); r.interrupt();
  const state = await Promise.race([running.then(() => "ended"), new Promise((d) => setTimeout(() => d("still waiting for the install after 2 s"), 2_000))]);
  const seen = r.lines.slice(-3);
  finish({ ok: false, stdout: "", stderr: "", code: 1, timedOut: true });
  show("L2 Ctrl-C twice during an install", { limitMs: ADB_INSTALL_TIMEOUT_MS, state, seen, code: await running, after: r.lines.slice(r.lines.indexOf(seen.at(-1)) + 1) });
}
process.exit(0);
