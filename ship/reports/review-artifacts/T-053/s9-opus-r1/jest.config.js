// Review only. FAULT=<key of faults.js> changes one source file in memory; no tracked file is touched.
const path = require("node:path");
const here = __dirname;
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const preset = require(path.resolve(here, "../../projects/yaarian/node_modules/jest-expo/jest-preset.js"));
const fault = process.env.FAULT || "none";
const wrap = Object.fromEntries(
  Object.entries(preset.transform).map(([pattern, value]) => {
    const [name, options] = Array.isArray(value) ? value : [value, {}];
    return [pattern, /babel-jest/.test(name) ? [path.join(here, "faulty.js"), { inner: name, options, fault }] : value];
  }),
);
module.exports = {
  ...preset,
  rootDir: app,
  roots: [app, here],
  // The app has its own copy of React; the probes, which lie outside it, must use the same one.
  moduleNameMapper: { ...preset.moduleNameMapper, "^react$": path.join(app, "node_modules/react"), "^react/(.*)$": path.join(app, "node_modules/react/$1") },
  transform: wrap,
  testMatch: ["**/*.test.ts"],
  modulePathIgnorePatterns: ["/copies/"],
  cacheDirectory: path.join(here, "cache", fault),
};
