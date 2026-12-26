// Review only. FAULT=<key of faults.js> changes source in memory (its line "fault X put in Y" proves it); no tracked file is touched.
// Folders: a10, a11, hij = the saved probes of earlier reviews, unchanged; q = this review's own.
const path = require("node:path");
const here = __dirname;
const root = path.resolve(here, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian");
const app = path.join(root, "apps/mobile");
const preset = require(path.join(root, "node_modules/jest-expo/jest-preset.js"));
const fault = process.env.FAULT || "none";
const wrap = Object.fromEntries(
  Object.entries(preset.transform).map(([pattern, value]) => {
    const [name, options] = Array.isArray(value) ? value : [value, {}];
    return [pattern, /babel-jest/.test(name) ? [path.join(here, "faulty.js"), { inner: name, options, fault }] : value];
  }),
);
const own = process.env.APPSIDE === "1";
module.exports = {
  ...preset,
  rootDir: app,
  roots: own ? [app] : [app, here],
  moduleNameMapper: own
    ? preset.moduleNameMapper
    : {
        ...preset.moduleNameMapper,
        "^/home/[^/]+/[.]paseo-trial/worktrees/[^/]+/t-[^/]+-review-opus/projects/yaarian/(.*)$": root+"/$1",
        "^([.][.]/)+projects/yaarian/(.*)$": root+"/$2",
        "^react$": path.join(app, "node_modules/react"),
        "^react/(.*)$": path.join(app, "node_modules/react/$1"),
        "^react-reconciler$": path.join(root, "node_modules/react-reconciler"),
        "^react-reconciler/(.*)$": path.join(root, "node_modules/react-reconciler/$1"),
      },
  ...(own ? {} : { modulePaths: [path.join(app, "node_modules"), path.join(root, "node_modules")] }),
  transform: wrap,
  testMatch: ["**/*.test.ts"],
  modulePathIgnorePatterns: ["/copies/"],
  cacheDirectory: path.join(here, "cache", `${own ? "app-" : ""}${fault}`),
};
