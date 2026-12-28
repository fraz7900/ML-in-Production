// Scratch of the S6b2b review: runs *.check.ts here against the reviewed sources, unchanged.
const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra";
const backend = `${top}/projects/yaarian/services/backend`;

export default {
  root: `${top}/data/t052-s6b2b-o`,
  plugins: [{
    name: "scratch-imports-from-the-backend",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!importer?.includes("/t052-s6b2b-o/")) return null;
      if (source.startsWith("@erase/")) return this.resolve(`./${source.slice(7)}`, `${backend}/src/safety/erase/loop.ts`, { skipSelf: true });
      if (source.startsWith("@src/")) return this.resolve(`./${source.slice(5)}`, `${backend}/src/app.ts`, { skipSelf: true });
      return null;
    },
  }],
  test: { globals: true, silent: false, include: ["*.check.ts"], testTimeout: 1_500_000, hookTimeout: 60_000 },
};
