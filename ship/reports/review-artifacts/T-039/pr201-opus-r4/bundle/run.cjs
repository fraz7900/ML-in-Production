// Four real bundles (two at a time), then the gate is attacked in a bare VM.
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const out = path.join(__dirname, "out");
const tmp = path.join(__dirname, "tmp");
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(tmp, { recursive: true });
const BUILDS = [["dev", undefined], ["dev", "development"], ["dev", "production"], ["release", "development"]];
const file = ([mode, env]) => path.join(out, `${mode}-${env ?? "unset"}.js`);

function build(job) {
  const env = { ...process.env, TMPDIR: tmp, NODE_ENV: "development", BABEL_ENV: "development" };
  delete env.EXPO_PUBLIC_APP_ENV;
  if (job[1] !== undefined) env.EXPO_PUBLIC_APP_ENV = job[1];
  return new Promise((resolve, reject) =>
    execFile(process.execPath, [path.join(__dirname, "build.cjs"), job[0], file(job)], { env, timeout: 120000 }, (error, so, se) =>
      error ? reject(new Error(se || String(error))) : resolve()),
  );
}

const parts = { guard: { isInstalled: () => true, protect() {} }, sdk: { setLogLevel() {} }, createRoom: () => ({}) };

function load(job, os) {
  const context = { URL, console, setTimeout, clearTimeout, performance, AbortController, runtimeOs: os, touched: [] };
  context.global = context;
  vm.runInNewContext(fs.readFileSync(file(job), "utf8"), context);
  return context;
}

async function use(context) {
  const native = context.probe.nativeBridges.createAndroidDevNative(parts);
  const permission = await native.capture.requestPermission();
  const track = await native.capture.acquire({ leaseId: 1, signal: new AbortController().signal });
  const lease = native.audio.open({ sessionId: "S", callId: "C", gen: 1 });
  const started = (await native.audio.start(lease)).status;
  return { permission, track: track !== null, started, touched: context.touched.join(",") };
}

(async () => {
  const t0 = Date.now();
  await Promise.all([build(BUILDS[0]).then(() => build(BUILDS[1])), build(BUILDS[2]).then(() => build(BUILDS[3]))]);
  console.log("built in", Date.now() - t0, "ms");
  for (const job of BUILDS) {
    const name = path.basename(file(job));
    console.log("\n##", name, "exports:", Object.keys(load(job, "android").probe.nativeBridges).join(","));
    const code = fs.readFileSync(file(job), "utf8");
    const at = code.indexOf("function androidDevBridgesAllowed");
    console.log(code.slice(at, at + 520));
    for (const os of ["android", "ios"]) {
      const c = load(job, os);
      console.log(os, "as built      ", "config:", c.probe.configSays(), JSON.stringify(await use(c)));
      const m = load(job, os);
      let set = "accepted";
      try {
        m.probe.setEnv("development");
      } catch (error) {
        set = "refused (" + error.message.slice(0, 40) + ")";
      }
      console.log(os, "env set later ", set, "config:", m.probe.configSays(), JSON.stringify(await use(m)));
      const d = load(job, os);
      d.__DEV__ = true;
      if (d.process) d.process.env = { EXPO_PUBLIC_APP_ENV: "development" };
      console.log(os, "+ __DEV__ true", "config:", d.probe.configSays(), JSON.stringify(await use(d)));
    }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
