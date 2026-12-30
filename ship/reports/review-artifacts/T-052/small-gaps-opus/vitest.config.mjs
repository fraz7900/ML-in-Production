// For probe.test.ts only: the scratch lies outside the project, so the bare name `vitest` needs a path.
const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus";
export default {
  root: `${top}/projects/yaarian/services/backend`,
  resolve: { alias: { vitest: `${top}/projects/yaarian/node_modules/vitest/dist/index.js` } },
  server: { fs: { strict: false } },
  test: { testTimeout: 15_000, hookTimeout: 40_000 },
};
