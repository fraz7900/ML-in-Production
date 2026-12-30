// Review scratch (T-053 report-times, Opus): runs the probe that lies outside the project against the project's sources.
const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus";
const yaarian = `${top}/projects/yaarian`;

export default {
  root: `${top}/data/t053-rt-o`,
  resolve: {
    alias: [
      { find: /^vitest$/, replacement: `${yaarian}/node_modules/vitest/dist/index.js` },
      { find: /^@yaarian\/shared$/, replacement: `${yaarian}/packages/shared/dist/index.js` },
      { find: /^\.\.\/test-db\.js$/, replacement: `${yaarian}/services/backend/src/test-db.ts` },
      { find: /^@src\//, replacement: `${yaarian}/services/backend/src/` },
    ],
  },
  test: { reporters: ["verbose"], silent: false, include: ["*.test.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
};
