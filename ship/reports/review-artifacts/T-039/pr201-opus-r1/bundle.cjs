// Opus round-1 evidence for PR #201: bundles a real app file with the app's own Metro config and prints what is left of
// the Android gate. Writes nothing into the app. Usage: node bundle.cjs <file under apps/mobile> <release|dev> <platform>
const path = require("node:path");
const { createRequire } = require("node:module");

const app = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const fromApp = createRequire(path.join(app, "package.json"));
const Metro = fromApp("metro");
const { getDefaultConfig } = fromApp("expo/metro-config");

async function main() {
  const [file, mode, platform] = process.argv.slice(2);
  const config = { ...getDefaultConfig(app), maxWorkers: 2, resetCache: true, cacheStores: [], reporter: { update() {} } };
  const { code } = await Metro.runBuild(config, { entry: path.join(app, file), dev: mode === "dev", minify: false, platform });
  const at = code.indexOf("function createAndroidDevNative");
  const calls = code.split("createAndroidDevNative").length - 1;
  console.log(`== ${file} ${mode} ${platform}: ${code.length} characters, name appears ${calls} times`);
  console.log(at < 0 ? "function not in the bundle" : code.slice(at, at + 520));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
