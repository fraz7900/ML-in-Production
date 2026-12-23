// Run from projects/yaarian/services/backend: npx vitest run --config <this file>
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
export default {
  root,
  cacheDir: `${root}/data/s4e-opus-r2/vite-cache`,
  resolve: {
    alias: {
      vitest: `${root}/projects/yaarian/node_modules/vitest/dist/index.js`,
      "@yaarian/shared": `${root}/projects/yaarian/node_modules/@yaarian/shared`,
    },
  },
  server: { fs: { allow: [root] } },
  test: { include: ["data/s4e-opus-r2/*.backend.ts"], maxWorkers: 1 },
};
