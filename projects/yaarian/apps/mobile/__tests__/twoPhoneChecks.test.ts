import { spawnSync } from "node:child_process";
import { join } from "node:path";

/**
 * Runs the Python checks of the two-phone helper, runbook and compose override, so CI covers them
 * (F-T-020-361). Needs python3 and Docker Compose 2.24 or newer; `docker compose config` only, nothing starts.
 */
describe("two-phone Python checks", () => {
  it.each(["check_two_phone_run.py", "check_two_phone_review.py"])(
    "%s passes",
    (file) => {
      const result = spawnSync("python3", ["-B", join(__dirname, "..", "scripts", file)], {
        encoding: "utf8",
        timeout: 120_000,
      });
      expect(result.status === 0 ? "" : `exit ${result.status}\n${result.stderr}`).toBe("");
    },
    150_000,
  );
});
