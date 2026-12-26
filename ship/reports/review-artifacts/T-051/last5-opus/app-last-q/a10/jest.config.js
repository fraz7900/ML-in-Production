// Review only. FAULT=<key of faults.js> changes one source file in memory; no tracked file is touched.
const path = require("node:path");
const here = __dirname;
const root = path.resolve(here, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian");
const app = path.join(root, "apps/mobile");
const preset = require(path.join(root, "node_modules/jest-expo/jest-preset.js"));
module.exports = {
  ...preset,
  rootDir: app,
  roots: [app, here],
  moduleNameMapper: {
    ...preset.moduleNameMapper,
    "^react$": path.join(app, "node_modules/react"),
    "^react/(.*)$": path.join(app, "node_modules/react/$1"),
    "^react-reconciler$": path.join(root, "node_modules/react-reconciler"),
    "^react-reconciler/(.*)$": path.join(root, "node_modules/react-reconciler/$1"),
  },
  modulePaths: [path.join(app, "node_modules"), path.join(root, "node_modules")],

  testMatch: ["**/*.test.ts"],
  testPathIgnorePatterns: ["s1c.probe"],
  modulePathIgnorePatterns: ["/copies/"],
  cacheDirectory: path.join(here, "cache", "baseline"),
};
