// node build.cjs <release|dev> <output file>
const path = require("node:path");
const fs = require("node:fs");
const app = path.resolve(__dirname, "../../../projects/yaarian/apps/mobile");
const req = require("node:module").createRequire(path.join(app, "package.json"));
const Metro = req("metro");
const { getDefaultConfig } = req("expo/metro-config");
const stubs = { "react-native": "stub-rn.js", "@livekit/react-native": "stub-lk.js", "@livekit/react-native-webrtc": "stub-wr.js" };

(async () => {
  const [mode, out] = process.argv.slice(2);
  const base = getDefaultConfig(app);
  const config = {
    ...base,
    maxWorkers: 1,
    resetCache: true,
    cacheStores: [],
    reporter: { update() {} },
    watchFolders: [...(base.watchFolders ?? []), __dirname],
    resolver: {
      ...base.resolver,
      resolveRequest: (ctx, name, platform) =>
        stubs[name] ? { type: "sourceFile", filePath: path.join(__dirname, stubs[name]) } : ctx.resolveRequest(ctx, name, platform),
    },
  };
  const { code } = await Metro.runBuild(config, { entry: path.join(__dirname, "entry.ts"), dev: mode === "dev", minify: false, platform: "android" });
  fs.writeFileSync(out, code);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
