const { join } = require("node:path");

const root = join(__dirname, "../../projects/yaarian");
const app = join(root, "apps/mobile");
const preset = require(join(root, "node_modules/jest-expo/jest-preset.js"));

// The preset's own entry for ts and js files, with transform.cjs in the place of babel-jest.
const transform = Object.fromEntries(
  Object.entries(preset.transform).map(([pattern, entry]) => {
    const [name, options] = Array.isArray(entry) ? entry : [entry, {}];
    return [pattern, name.includes("babel-jest") ? [join(__dirname, "transform.cjs"), options] : entry];
  }),
);

module.exports = {
  ...preset,
  rootDir: app,
  roots: [app, join(__dirname, "probes")],
  modulePaths: [join(app, "node_modules"), join(root, "node_modules")],
  moduleNameMapper: { ...(preset.moduleNameMapper ?? {}), "^@app/(.*)$": join(app, "$1") },
  transform,
  cacheDirectory: join(__dirname, "cache", process.env.FAULT ?? "none"),
};
