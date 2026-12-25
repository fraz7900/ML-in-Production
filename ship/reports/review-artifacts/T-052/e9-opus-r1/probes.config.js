// Review only: my probes over the proposed repair (fix1) and over the faults that the builder's tests do not see. ONE jest run.
const path = require("node:path");
const base = require("./jest.config.js");
const RUNS = { fix1: ["lost"], a13: ["acts"], a14: ["acts"], a15: ["acts"] };
module.exports = {
  projects: Object.entries(RUNS).map(([fault, names]) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(Object.entries(base.transform).map(([pattern, value]) => [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value])),
    roots: [__dirname],
    testMatch: names.map((name) => `**/${name}.probe.test.ts`),
    cacheDirectory: path.join(__dirname, "cache", fault),
  })),
};
