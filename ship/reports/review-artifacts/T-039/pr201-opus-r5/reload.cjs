// Real Expo Metro bundles of nativeBridges.ts (native modules stubbed). Run from the worktree root.
// For each build: gate as built; variable set later (old and new parts); module run again by Metro's own __accept
// (what Fast Refresh does) after the variable was set; the variable set before the first load; a full reload.
const path = require("node:path");
const vm = require("node:vm");
const fs = require("node:fs");
process.env.TMPDIR = __dirname;
const app = path.resolve("projects/yaarian/apps/mobile");
process.chdir(app);
const Metro = require(require.resolve("metro", { paths: [app] }));
const { getDefaultConfig } = require(require.resolve("expo/metro-config", { paths: [app] }));
const entry = path.join(__dirname, "reload-entry.ts");
const stub = path.join(__dirname, "stub.ts");
fs.writeFileSync(
  entry,
  `declare const module: any; declare const global: any;
if (module.hot) module.hot.accept();
if (global.setBeforeLoad) global.wrote = Reflect.set(process.env, "EXPO_PUBLIC_APP_ENV", "development");
global.api = require("../../projects/yaarian/apps/mobile/src/calls/nativeBridges");
`,
);
const base = getDefaultConfig(app);
const NATIVE = ["react-native", "@livekit/react-native", "@livekit/react-native-webrtc"];
const config = {
  ...base,
  watchFolders: [...base.watchFolders, __dirname],
  maxWorkers: 1,
  resetCache: true,
  cacheStores: [],
  reporter: { update() {} },
  resolver: {
    ...base.resolver,
    resolveRequest: (c, n, p) => (NATIVE.includes(n) ? { type: "sourceFile", filePath: stub } : c.resolveRequest(c, n, p)),
  },
};
async function reach(c, parts) {
  c.calls.length = 0;
  await parts.capture.requestPermission();
  await parts.capture.acquire({ leaseId: 1, signal: new AbortController().signal });
  const lease = parts.audio.open({ sessionId: "a", callId: "c", gen: 1 });
  await parts.audio.start(lease);
  await parts.audio.stop(lease);
  return c.calls.join(",") || "closed";
}
function load(code, platform, extra = {}) {
  const c = { platform, URL, console, calls: [], setTimeout, clearTimeout, performance, ...extra };
  c.global = c;
  vm.runInNewContext(code, c);
  return c;
}
function rerun(c) {
  if (typeof c.__accept !== "function") return "no __accept in this bundle";
  const mods = [...c.__r.getModules()];
  const find = (part) => mods.find(([, m]) => String(m.verboseName).includes(part));
  const [id, mod] = find("nativeBridges");
  const [entryId] = find("reload-entry");
  c.__accept(id, mod.factory, mod.dependencyMap, { [id]: [entryId], [entryId]: [] });
  return "module run again";
}
async function build(platform, dev, env) {
  if (env === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
  else process.env.EXPO_PUBLIC_APP_ENV = env;
  const { code } = await Metro.runBuild(config, { entry, dev, minify: false, platform });
  const at = code.indexOf("BUILD_APP_ENV =");
  console.log(`\n== ${dev ? "development" : "release"} bundle, ${platform}, EXPO_PUBLIC_APP_ENV=${JSON.stringify(env)}`);
  console.log("   code:", at < 0 ? "no BUILD_APP_ENV left" : code.slice(at, at + 70).split("\n")[0]);
  const fn = code.indexOf("function androidDevBridgesAllowed");
  if (!dev) console.log("   gate:", fn < 0 ? "removed" : code.slice(fn, fn + 160).replace(/\s+/g, " "));
  const c = load(code, platform);
  const old = c.api.createAndroidDevNative({});
  console.log("   as built:", await reach(c, old));
  const wrote = Reflect.set(c.process.env, "EXPO_PUBLIC_APP_ENV", "development");
  c.__DEV__ = true;
  console.log(`   set later (write ${wrote}): old parts`, await reach(c, old), "| new parts", await reach(c, c.api.createAndroidDevNative({})));
  const how = rerun(c);
  console.log(`   ${how}: old parts`, await reach(c, old), "| new parts", await reach(c, c.api.createAndroidDevNative({})));
  const before = c.api.createAndroidDevNative({}).audio;
  rerun(c);
  console.log("   same shared queue after another run:", before === c.api.createAndroidDevNative({}).audio);
  const first = load(code, platform, { setBeforeLoad: true });
  console.log(`   set before first load (write ${first.wrote}):`, await reach(first, first.api.createAndroidDevNative({})));
  const fresh = load(code, platform);
  console.log("   full reload:", await reach(fresh, fresh.api.createAndroidDevNative({})));
}
(async () => {
  for (const env of [undefined, "", "staging", "production", "development"]) await build("android", true, env);
  await build("ios", true, "development");
  for (const env of [undefined, "development", "staging", "production"]) await build("android", false, env);
})().catch((e) => {
  console.error(e.stack.slice(0, 1500));
  process.exitCode = 1;
});
