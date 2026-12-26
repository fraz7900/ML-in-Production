// Review only. FAULTS=<names of faults.js, with comma> changes source in memory; no tracked file is touched. "none" is the
// head itself. Each fault is a project of its own with its own cache folder. TESTS: file names without ".test.ts".
const path = require("node:path");
const here = __dirname;
const root = path.resolve(here, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian");
const app = path.join(root, "apps/mobile");
const preset = require(path.join(root, "node_modules/jest-expo/jest-preset.js"));
const { FAULTS = "none", TESTS = "" } = process.env;
module.exports = {
  projects: FAULTS.split(",").map((fault) => ({
    ...preset,
    displayName: fault,
    rootDir: app,
    roots: [app, here],
    modulePaths: [path.join(app, "node_modules"), path.join(root, "node_modules")],
    transform: Object.fromEntries(
      Object.entries(preset.transform).map(([pattern, value]) => {
        const [name, options] = Array.isArray(value) ? value : [value, {}];
        return [pattern, /babel-jest/.test(name) ? [path.join(here, "faulty.js"), { inner: name, options, fault }] : value];
      }),
    ),
    testMatch: TESTS.split(",").map((name) => `**/${name}.test.ts`),
    cacheDirectory: path.join(here, "cache", fault),
  })),
};
