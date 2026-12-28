// Scratch of the S6b1a review: runs *.check.ts here against the reviewed sources, unchanged.
const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const erase = `${top}/projects/yaarian/services/backend/src/safety/erase`;
const backend = `${top}/projects/yaarian/services/backend`;

export default {
  root: `${top}/data/t052-s6b1a-o`,
  plugins: [{
    name: "old-loop-stands-in-the-erase-folder",
    enforce: "pre" as const,
    async resolveId(this: any, source: string, importer: string | undefined) {
      if (!importer?.includes("/t052-s6b1a-o/")) return null;
      if (importer.endsWith("/old-loop.ts") && source.startsWith(".")) {
        return this.resolve(source, `${erase}/loop.ts`, { skipSelf: true });
      }
      if (source.startsWith("@erase/")) return this.resolve(`./${source.slice(7)}`, `${erase}/loop.ts`, { skipSelf: true });
      if (source.startsWith("@src/")) return this.resolve(`./${source.slice(5)}`, `${backend}/src/app.ts`, { skipSelf: true });
      return null;
    },
  }],
  test: { globals: true, silent: false, include: ["*.check.ts"], testTimeout: 600_000, hookTimeout: 60_000 },
};
