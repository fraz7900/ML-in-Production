// Review only: ONE jest run on several workers. Each name in FAULTS is a project of its own with its own cache folder.
// TESTS: file names, with comma, of this folder (probes) or of the app's __tests__.
const path = require("node:path");
const base = require("./jest.config.js");
const { FAULTS = "none", TESTS = "", SLICE = "a7b1" } = process.env;
module.exports = {
  projects: FAULTS.split(",").map((fault) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(Object.entries(base.transform).map(([pattern, value]) => [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value])),
    testMatch: TESTS.split(",").map((name) => `**/${name}.test.ts`),
    cacheDirectory: path.join(__dirname, "cache", `${SLICE}-${fault}`),
  })),
};
