// Review only (small bundle, O). FAULT = none | base | a key of FAULTS in transform.cjs; OWN=1 runs the app's own tests.
const path = require("node:path");
const here = __dirname;
const root = path.resolve(here, "../../projects/yaarian");
const app = path.join(root, "apps/mobile");
const preset = require(path.join(root, "node_modules/jest-expo/jest-preset.js"));
const own = process.env.OWN === "1";
const transform = Object.fromEntries(Object.entries(preset.transform).map(([pattern, value]) => {
  const [name, options] = Array.isArray(value) ? value : [value, {}];
  return [pattern, /babel-jest/.test(name) ? [path.join(here, "transform.cjs"), { inner: name, options, fault: process.env.FAULT || "none" }] : value];
}));
module.exports = {
  ...preset,
  rootDir: app,
  roots: own ? [app] : [app, here],
  moduleNameMapper: own ? preset.moduleNameMapper : {
    ...preset.moduleNameMapper,
    "^([.][.]/)+projects/yaarian/(.*)$": `${root}/$2`,
    "^react$": path.join(app, "node_modules/react"),
    "^react/(.*)$": path.join(app, "node_modules/react/$1"),
  },
  ...(own ? {} : { modulePaths: [path.join(app, "node_modules"), path.join(root, "node_modules")] }),
  transform,
  testMatch: ["**/*.test.ts"],
  cacheDirectory: path.join(here, "cache"),
};
