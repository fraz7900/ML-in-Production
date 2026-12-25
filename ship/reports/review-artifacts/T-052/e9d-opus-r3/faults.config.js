// Review only: ONE jest run; each fault is a project of its own with its own cache folder. The app's own tests, or with
// PROBES=1 the random orders over the faults of the controller, to show that they notice one.
const path = require("node:path");
const base = require("./jest.config.js");
const probes = process.env.PROBES === "1";
const faults = ["none", ...Object.keys(require("./faults.js"))].filter((name) => (probes ? name === "none" || name[0] === "a" : !process.env.PART || process.env.PART.includes(name[0])));
module.exports = {
  projects: faults.map((fault) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(Object.entries(base.transform).map(([pattern, value]) => [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value])),
    roots: [probes ? __dirname : path.join(base.rootDir, "__tests__")],
    testMatch: probes ? ["**/orders1.probe.test.ts"] : ["deleteAccount", "deletionFarewell", "deleteScreen"].map((name) => `**/__tests__/${name}.test.ts`),
    cacheDirectory: path.join(__dirname, "cache", `${probes ? "p" : "f"}-${fault}`),
  })),
};
