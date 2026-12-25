// Review only, no source transformations beyond the app preset.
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
    "^react$": path.join(app, "node_modules/react"),
    "^react/(.*)$": path.join(app, "node_modules/react/$1"),
    "^react-reconciler$": path.join(root, "node_modules/react-reconciler"),
    "^react-reconciler/(.*)$": path.join(root, "node_modules/react-reconciler/$1"),
  },
  modulePaths: [path.join(app, "node_modules"), path.join(root, "node_modules")],

  testMatch: ["**/*.test.ts"],
  testPathIgnorePatterns: ["s1c.probe"],
  modulePathIgnorePatterns: ["/copies/"],
  cacheDirectory: path.join(here, "cache", "probes"),
};

