// Review only: ONE jest run; each fault is a project of its own with its own cache folder. PROBES=1: my probes instead of the builder's tests.
const path = require("node:path");
const base = require("./jest.config.js");
const all = Object.keys(require("./faults.js"));
const part = process.env.PART;
const faults = part === undefined ? all : all.filter((name) => part.split(",").some((start) => name.startsWith(start)));
const TESTS = ["s5cPoints", "h11bPoints", "loaderStore", "pleaseUpdate", "invitationCode", "existingAccount", "register*", "signedInApp*", "suspended", "signOutQuestion", "pr200-approot", "practiceScreen", "t033-s3e-safety-notice"];
const probes = process.env.PROBES !== undefined;
module.exports = {
  projects: ["none", ...faults].map((fault) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(
      Object.entries(base.transform).map(([pattern, value]) =>
        [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value]),
    ),
    roots: [probes ? __dirname : path.join(base.rootDir, "__tests__")],
    testMatch: probes ? ["**/t051-h11b-opus-r2/*.probe.test.ts"] : TESTS.map((name) => `**/__tests__/${name}.test.ts`),
    cacheDirectory: path.join(__dirname, "cache", fault),
  })),
};
