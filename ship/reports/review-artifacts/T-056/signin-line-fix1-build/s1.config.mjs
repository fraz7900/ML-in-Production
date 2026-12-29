// Opus probe S1 against the repaired line: the probe is loaded in place of session-gone.test.ts, no tracked file changes.
import { readFileSync } from "node:fs";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/projects/yaarian/services/backend";
const PROBE = new URL("./s1.probe.ts", import.meta.url);

export default {
  root: ROOT,
  plugins: [{
    name: "s1",
    enforce: "pre",
    load(id) {
      if (!id.split("?")[0].endsWith("/src/auth/session-gone.test.ts")) return undefined;
      console.log("S1 probe loaded");
      return readFileSync(PROBE, "utf8");
    },
  }],
  test: { testTimeout: 15_000, hookTimeout: 40_000, disableConsoleIntercept: true },
};
