// Review only. One config for Astra's unchanged probes (a6/, a7a/) and my own (own/).
// PROBE_CACHE names the cache folder; FAULT names a deliberate fault (see fault.js), applied in memory only.
const path = require("node:path");
const here = __dirname;
const root = path.resolve(here, "../../projects/yaarian");
const app = path.join(root, "apps/mobile");
const preset = require(path.join(root, "node_modules/jest-expo/jest-preset.js"));
module.exports = {
  ...preset,
  rootDir: app,
  roots: [app, here],
  moduleNameMapper: {
    ...preset.moduleNameMapper,
    "^\\.\\./\\.\\./projects/yaarian/(.*)$": path.join(root, "$1"),
    "^react$": path.join(app, "node_modules/react"),
    "^react/(.*)$": path.join(app, "node_modules/react/$1"),
    "^react-reconciler$": path.join(root, "node_modules/react-reconciler"),
    "^react-reconciler/(.*)$": path.join(root, "node_modules/react-reconciler/$1"),
  },
  modulePaths: [path.join(app, "node_modules"), path.join(root, "node_modules")],
  testMatch: ["**/*.test.ts"],
  cacheDirectory: path.join(here, "cache", process.env.PROBE_CACHE || "baseline"),
};
