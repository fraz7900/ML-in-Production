// Review only: ONE jest run; each fault is a project of its own with its own cache folder. PART=a,b picks the groups.
const path = require("node:path");
const base = require("./jest.config.js");
const TESTS = {
  n: ["deleteAccount", "deletionFarewell", "deleteScreen", "signedInAppCallLayer"],
  a: ["deleteAccount", "deletionFarewell"],
  b: ["deleteScreen", "signedInAppCallLayer"],
  f: ["deleteAccount", "deletionFarewell", "deleteScreen"],
};
const parts = (process.env.PART || "n,a,b").split(",");
const faults = ["none", ...Object.keys(require("./faults.js"))].filter((name) => parts.includes(name[0]));
module.exports = {
  projects: faults.map((fault) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(Object.entries(base.transform).map(([pattern, value]) => [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value])),
    roots: [path.join(base.rootDir, "__tests__")],
    testMatch: TESTS[fault[0]].map((name) => `**/__tests__/${name}.test.ts`),
    cacheDirectory: path.join(__dirname, "cache", `f-${fault}`),
  })),
};
