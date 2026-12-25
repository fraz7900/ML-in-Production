// Review only: ONE jest run; each fault is a project of its own with its own cache folder. PART=a,b,c,d picks the groups.
const path = require("node:path");
const base = require("./jest.config.js");
const TESTS = {
  a: ["deleteAccount", "deletionFarewell"],
  b: ["deleteScreen", "contactAddress"],
  c: ["deleteAccount", "deleteScreen", "deletionFarewell"],
  d: ["h11bPoints", "contactAddress", "invitationCode"],
  e: ["h11bPoints", "invitationCode", "pleaseUpdate", "loaderStore", "s5cPoints"],
};
const parts = (process.env.PART || "a,b,c,d").split(",");
const faults = Object.keys(require("./faults.js")).filter((name) => parts.includes(name[0]));
module.exports = {
  projects: faults.map((fault) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(Object.entries(base.transform).map(([pattern, value]) => [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value])),
    roots: [path.join(base.rootDir, "__tests__")],
    testMatch: TESTS[fault[0]].map((name) => `**/__tests__/${name}.test.ts`),
    cacheDirectory: path.join(__dirname, "cache", fault),
  })),
};
