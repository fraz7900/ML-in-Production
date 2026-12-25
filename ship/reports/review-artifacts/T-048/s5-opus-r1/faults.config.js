// Review only: ONE jest run; each fault is a project of its own with its own cache folder.
const path = require("node:path");
const base = require("./jest.config.js");
const all = Object.keys(require("./faults.js"));
const part = process.env.PART;
const faults = part === undefined ? all : all.filter((name) => part.split(",").some((start) => name.startsWith(start)));
const TESTS = ["signOutQuestion", "existingAccount", "suspended", "suspendedScreen", "sessionRenew*", "sessionRemount", "sessionController", "client*", "signedInApp*", "pr200-approot", "t033-s3b*", "t033-s3c-r1", "t033-s3d-unauthorized"];
module.exports = {
  projects: ["none", ...faults].map((fault) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(
      Object.entries(base.transform).map(([pattern, value]) =>
        [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value]),
    ),
    roots: [path.join(base.rootDir, "__tests__")],
    testMatch: TESTS.map((name) => `**/__tests__/${name}.test.ts`),
    cacheDirectory: path.join(__dirname, "cache", fault),
  })),
};
