// The faults that left no failing file in the long run, over the nearest tests only.
const all = require("./faults.config.js");
const REST = ["none", "a2_onlyOpenCheck", "a2_otherAccount", "a2_twice", "a2_reachableUnderChat", "a2_reachableUnderSetup", "a2_notDrawnInChat", "a3_upForgotten", "a3_callEndsIt", "b_anyStatus", "b_anyCode", "b_everyRequest", "b_overSession"];
const NEAR = ["signOutQuestion", "existingAccount", "suspended", "t033-s3c-r1", "sessionRemount", "pr200-approot"];
module.exports = {
  testTimeout: 60_000,
  projects: all.projects
    .filter(({ displayName }) => REST.includes(displayName))
    .map(({ passWithNoTests, ...project }) => ({ ...project, testMatch: NEAR.map((name) => `**/__tests__/${name}.test.ts`) })),
};
