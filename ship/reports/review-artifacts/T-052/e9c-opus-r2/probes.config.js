// Review only: my probes over the proposed repairs (fix1), and the random orders over faults, to show that they notice one.
const path = require("node:path");
const base = require("./jest.config.js");
const RUNS = process.env.PART === "2" ? { b5: ["again"], none: ["acts"] } : { fix1: ["lost", "again", "more", "lifted", "order"], a1: ["order"], a2: ["order"], a5: ["order"], a15: ["order"], a16: ["order"] };
module.exports = {
  projects: Object.entries(RUNS).map(([fault, names]) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(Object.entries(base.transform).map(([pattern, value]) => [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value])),
    roots: [__dirname],
    testMatch: names.map((name) => `**/${name}.probe.test.ts`),
    cacheDirectory: path.join(__dirname, "cache", `p-${fault}`),
  })),
};
