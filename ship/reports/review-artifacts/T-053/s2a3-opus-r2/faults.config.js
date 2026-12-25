// Review only: ONE jest run; each fault is a project of its own with its own cache folder.
const path = require("node:path");
const base = require("./jest.config.js");
const faults = Object.keys(require("./faults.js"));
module.exports = {
  projects: ["none", ...faults].map((fault) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(
      Object.entries(base.transform).map(([pattern, value]) =>
        [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value]),
    ),
    roots: [path.join(base.rootDir, "__tests__")],
    testMatch: ["**/__tests__/suspended.test.ts", "**/__tests__/suspendedScreen.test.ts"],
    cacheDirectory: path.join(__dirname, "cache", fault),
  })),
};
