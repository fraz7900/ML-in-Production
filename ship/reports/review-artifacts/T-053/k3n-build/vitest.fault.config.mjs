import path from "node:path";
import { defineConfig } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/node_modules/vitest/dist/config.js";
export default defineConfig({
  root: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian",
  test: {
    environment: "node",
    include: ["services/backend/src/staff/*.test.ts"],
    maxWorkers: 1,
    fileParallelism: false,
    experimental: { fsModuleCache: false },
  },
});
