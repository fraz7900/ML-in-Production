import { spawnSync } from "node:child_process";
import { join } from "node:path";

const yaarianDir = join(__dirname, "..", "..", "..");

describe("scripts/phone-call-test.ts (T-039 S4.3)", () => {
  it.each(["phone-call-test.test.ts", "phone-test-gaps.test.ts", "phone-test-before-phones.test.ts", "phone-test-more.test.ts", "phone-test-real-shell.test.ts", "phone-test-recovery.test.ts", "phone-test-gate.test.ts", "phone-reading.test.ts", "phone-rows.test.ts", "phone-record.test.ts", "phone-recorder.test.ts", "phone-record-io.test.ts", "phone-show.test.ts", "phone-record-live.test.ts"])("%s passes via tsx --test", (file) => {
    const tsxBin = join(yaarianDir, "node_modules", ".bin", "tsx");
    const res = spawnSync(tsxBin, ["--test", join(yaarianDir, "scripts", file)], {
      encoding: "utf8",
      cwd: yaarianDir,
      timeout: 30_000,
    });
    if (res.status !== 0) {
      throw new Error(`${file} failed:\n${res.stdout}\n${res.stderr}`);
    }
    expect(res.status).toBe(0);
  });
});
