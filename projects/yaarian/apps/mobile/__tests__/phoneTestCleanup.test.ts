import { spawnSync } from "node:child_process";
import { join } from "node:path";

const yaarianDir = join(__dirname, "..", "..", "..");

describe("scripts/phone-test-cleanup.ts (T-039 S4.3a)", () => {
  it("passes via tsx --test", () => {
    const tsxBin = join(yaarianDir, "node_modules", ".bin", "tsx");
    const res = spawnSync(tsxBin, ["--test", join(yaarianDir, "scripts", "phone-test-cleanup.test.ts")], {
      encoding: "utf8",
      cwd: yaarianDir,
      timeout: 30_000,
    });
    if (res.status !== 0) {
      throw new Error(`phone-test-cleanup.test.ts failed:\n${res.stdout}\n${res.stderr}`);
    }
    expect(res.status).toBe(0);
  });
});
