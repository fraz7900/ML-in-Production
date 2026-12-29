// The line as committed; a window may skip it (__t056NoLine), which is what the first slice alone does.
const TARGET = "/projects/yaarian/services/backend/src/auth/sign-in-line.ts";
const LINE = "if (this.#running < this.places) ++this.#running;";

export default {
  root: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/t056-signin-line",
  plugins: [{
    name: "t056-without-line",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(TARGET)) return undefined;
      if (!code.includes(LINE)) throw new Error("the line's first condition is not there");
      const changed = code.replace(LINE, `if (globalThis.__t056NoLine) return lookup();\n    ${LINE}`);
      return { code: `${changed}\nglobalThis.__t056Loaded = true;\n`, map: null };
    },
  }],
  test: { include: ["flood.test.ts"], globals: true, disableConsoleIntercept: true },
};
