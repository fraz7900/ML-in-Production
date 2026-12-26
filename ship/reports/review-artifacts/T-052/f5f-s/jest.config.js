// Review only. FAULT=<key of faults.js> changes source in memory; APPSIDE=1 runs the app's own tests, else the probes here.
const path = require("node:path");
const here = __dirname;
const root = path.resolve(here, "../../projects/yaarian");
const app = path.join(root, "apps/mobile");
const preset = require(path.join(root, "node_modules/jest-expo/jest-preset.js"));
const fault = process.env.FAULT || "none";
const own = process.env.APPSIDE === "1";
const transform = Object.fromEntries(
  Object.entries(preset.transform).map(([pattern, value]) => {
    const [name, options] = Array.isArray(value) ? value : [value, {}];
    return [pattern, /babel-jest/.test(name) ? [path.join(here, "faulty.js"), { inner: name, options, fault }] : value];
  }),
);
module.exports = {
  ...preset,
  rootDir: app,
  roots: own ? [app] : [app, here],
  moduleNameMapper: {"^@yaarian/shared$": path.join(here,"shared/index.js"), "^zod(.*)$": path.join(root,"node_modules/zod$1"), ...(own
    ? preset.moduleNameMapper
    : {
        ...preset.moduleNameMapper,
        "^/home/[^/]+/[.]paseo-trial/worktrees/[^/]+/t-[^/]+/projects/yaarian/(.*)$": `${root}/$1`,
        "^([.][.]/)+projects/yaarian/(.*)$": `${root}/$2`,
        "^react$": path.join(app, "node_modules/react"),
        "^react/(.*)$": path.join(app, "node_modules/react/$1"),
        "^react-reconciler$": path.join(root, "node_modules/react-reconciler"),
        "^react-reconciler/(.*)$": path.join(root, "node_modules/react-reconciler/$1"),
      })},
  modulePaths: [path.join(app, "node_modules"), path.join(root, "node_modules")],
  transform,
  testMatch: ["**/*.test.ts"],
  cacheDirectory: path.join(here, "cache"),
};
