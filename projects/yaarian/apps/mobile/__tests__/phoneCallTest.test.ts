import { spawnSync } from "node:child_process";
import { join } from "node:path";

const yaarianDir = join(__dirname, "..", "..", "..");

describe("scripts/phone-call-test.ts (T-039 S4.3)", () => {
  it("passes via tsx --test", () => {
    const tsxBin = join(yaarianDir, "node_modules", ".bin", "tsx");
    const res = spawnSync(tsxBin, ["--test", join(yaarianDir, "scripts", "phone-call-test.test.ts")], {
      encoding: "utf8",
      cwd: yaarianDir,
      timeout: 30_000,
    });
    if (res.status !== 0) {
      throw new Error(`phone-call-test.test.ts failed:\n${res.stdout}\n${res.stderr}`);
    }
    expect(res.status).toBe(0);
  });
});
