const { spawnSync } = require("node:child_process");
const { join } = require("node:path");

const yaarianDir = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/data/pr203-astra";

describe("scripts/phone-test-cleanup.ts (T-039 S4.3a)", () => {
  it("passes via tsx --test", () => {
    const tsxBin = join("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian", "node_modules", ".bin", "tsx");
    const res = spawnSync(tsxBin, ["--test", "--test-concurrency=1", join(yaarianDir, "scripts", "phone-test-cleanup.test.ts")], {
      encoding: "utf8",
      cwd: yaarianDir,
      timeout: 30_000,
    });
    console.log(res.stdout);
    if (res.status !== 0) {
      throw new Error(`phone-test-cleanup.test.ts failed:\n${res.stdout}\n${res.stderr}`);
    }
    expect(res.status).toBe(0);
  });
});
