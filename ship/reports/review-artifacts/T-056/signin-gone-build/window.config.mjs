// The repair as committed; a window may turn its condition off, which is what main 0fbbc538 does. The mark: __t056Loaded.
const TARGET = "/projects/yaarian/services/backend/src/auth/session-lookup.ts";
const LINE = "if (afterConnect < 1 || signal?.aborted) {";

export default {
  root: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/t056-signin",
  plugins: [{
    name: "t056-without-repair",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(TARGET)) return undefined;
      if (!code.includes(LINE)) throw new Error("the repair's line is not there");
      const changed = code.replace(LINE,
        "if (afterConnect < 1 || (!globalThis.__t056Without && signal?.aborted && ++globalThis.__t056GaveUp)) {");
      return { code: `${changed}\nglobalThis.__t056Loaded = true;\n`, map: null };
    },
  }],
  test: { include: ["window.test.ts"], globals: true, disableConsoleIntercept: true },
};
