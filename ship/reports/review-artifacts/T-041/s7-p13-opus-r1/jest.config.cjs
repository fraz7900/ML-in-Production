// Jest for this review: the app's own tests and the probes here, with one fault (FAULT) put in while reading.
const { join } = require("node:path");

const root = join(__dirname, "../../projects/yaarian");
const app = join(root, "apps/mobile");
const preset = require(join(root, "node_modules/jest-expo/jest-preset.js"));

const transformFor = (fault) => Object.fromEntries(
  Object.entries(preset.transform).map(([pattern, entry]) => {
    const [name, options] = Array.isArray(entry) ? entry : [entry, {}];
    return [pattern, name.includes("babel-jest") ? [join(__dirname, "transform.cjs"), { ...options, fault }] : entry];
  }),
);
const project = (fault) => ({
  ...preset,
  displayName: fault || "none",
  rootDir: app,
  roots: [app, join(__dirname, "probes")],
  modulePaths: [join(app, "node_modules"), join(root, "node_modules")],
  transform: transformFor(fault),
  moduleNameMapper: { ...(preset.moduleNameMapper || {}), "^react$": join(app, "node_modules/react"), "^react/(.*)$": join(app, "node_modules/react/$1") },
  cacheDirectory: join(__dirname, "cache", fault || "none"),
});
const faults = (process.env.FAULTS || "").split(",");
module.exports = { rootDir: app, projects: faults.map(project) };
