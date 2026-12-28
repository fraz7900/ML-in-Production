// Scratch of the S6b2a review (Opus): runs *.check.ts here against the reviewed sources, unchanged.
const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const mine = `${top}/data/t052-s6b2a-o`;
const backend = `${top}/projects/yaarian/services/backend`;
const erase = `${backend}/src/safety/erase`;

export default {
  root: mine,
  plugins: [{
    name: "scratch-imports",
    enforce: "pre" as const,
    async resolveId(this: any, source: string, importer: string | undefined) {
      if (!importer?.includes("/t052-s6b2a-o/")) return null;
      if (source.startsWith("@erase/")) return this.resolve(`./${source.slice(7)}`, `${erase}/loop.ts`, { skipSelf: true });
      // The sources of the base commit, whole, in old/: their packages are those of the worktree.
      if (source.startsWith("@old/")) return this.resolve(`./${source.slice(5)}`, `${mine}/old/${erase.slice(top.length + 1)}/loop.ts`, { skipSelf: true });
      if (importer.includes("/old/") && !source.startsWith(".") && !source.startsWith("/") && !source.startsWith("node:")) {
        return this.resolve(source, `${erase}/loop.ts`, { skipSelf: true });
      }
      return null;
    },
  }],
  test: { globals: true, silent: false, include: ["*.check.ts"], testTimeout: 1_500_000, hookTimeout: 60_000 },
};
