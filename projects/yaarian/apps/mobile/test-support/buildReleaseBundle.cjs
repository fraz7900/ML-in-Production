/* eslint-disable @typescript-eslint/no-require-imports, no-undef -- a plain Node script, run by releaseBundle.test.ts */
// Bundles releaseSignalingEntry.ts with Metro and the app's own Expo config, then writes the JavaScript to stdout.
// The argument "release" builds with `dev: false`, as a release build does; "dev" builds the development control.
const path = require("node:path");
const Metro = require("metro");
const { getDefaultConfig } = require("expo/metro-config");

async function main() {
  const base = getDefaultConfig(path.resolve(__dirname, ".."));
  const config = { ...base, maxWorkers: 1, resetCache: true, cacheStores: [], reporter: { update() {} } };
  // "app-release" and "app-dev" print the module paths of the graph of the app's REAL entry instead (T-039 S4.1).
  if (process.argv[2].startsWith("app-")) {
    const entries = [path.resolve(__dirname, "../index.ts")];
    const graph = await Metro.buildGraph(config, { entries, dev: process.argv[2] === "app-dev", platform: "android" });
    process.stdout.write(JSON.stringify([...graph.dependencies.keys()]));
    return;
  }
  const entry = path.join(__dirname, "releaseSignalingEntry.ts");
  const dev = process.argv[2] === "dev";
  const { code } = await Metro.runBuild(config, { entry, dev, minify: false, platform: "android" });
  process.stdout.write(code);
}

main().catch((error) => {
  process.stderr.write(String(error instanceof Error ? error.stack : error));
  process.exitCode = 1;
});
