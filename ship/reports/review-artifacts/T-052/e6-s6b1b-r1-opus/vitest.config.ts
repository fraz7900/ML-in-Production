// Scratch of the S6b1b review: runs *.check.ts here against the reviewed sources, unchanged.
const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const backend = `${top}/projects/yaarian/services/backend`;
const erase = `${backend}/src/safety/erase`;

export default {
  root: `${top}/data/t052-s6b1b-o`,
  plugins: [{
    name: "scratch-imports-from-the-erase-folder",
    enforce: "pre" as const,
    async resolveId(this: any, source: string, importer: string | undefined) {
      if (!importer?.includes("/t052-s6b1b-o/")) return null;
      if (importer.endsWith("/old-call-step.ts") && source.startsWith(".")) {
        return this.resolve(source, `${erase}/loop.ts`, { skipSelf: true });
      }
      if (source.startsWith("@erase/")) return this.resolve(`./${source.slice(7)}`, `${erase}/loop.ts`, { skipSelf: true });
      return null;
    },
  }],
  test: { globals: true, silent: false, include: ["*.check.ts"], testTimeout: 600_000, hookTimeout: 60_000 },
};
