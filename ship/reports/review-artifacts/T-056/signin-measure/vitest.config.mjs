// The measurement's own config. One change in memory, off unless a window turns it on: a sign-in whose phone has left
// while it waited for a connection gives the connection back at once, before BEGIN. The mark: __t056Loaded.
const TARGET = "/projects/yaarian/services/backend/src/auth/session-lookup.ts";
const LINE = "if (afterConnect < 1) {";

export default {
  root: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/t056-signin",
  plugins: [{
    name: "t056-give-up",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(TARGET)) return undefined;
      if (!code.includes(LINE)) throw new Error("the line to change is not there");
      const changed = code.replace(LINE,
        "if (afterConnect < 1 || (globalThis.__t056GiveUp && requestSignal().aborted && ++globalThis.__t056GaveUp)) {");
      return { code: `import { requestSignal } from "../admission.js";\n${changed}\nglobalThis.__t056Loaded = true;\n`, map: null };
    },
  }],
  test: { include: ["measure.test.ts"], globals: true, disableConsoleIntercept: true },
};
