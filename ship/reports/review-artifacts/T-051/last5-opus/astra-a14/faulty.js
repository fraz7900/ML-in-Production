const { createRequire } = require("node:module");
const fs = require("node:fs");
const path = require("node:path");
const fromApp = createRequire(path.resolve(__dirname, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/node_modules/jest-expo/package.json"));
const FAULTS = require("./faults.js");

module.exports = {
  createTransformer({ inner, options, fault }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    const change = (source, file) => {
      const wanted = FAULTS[fault];
      if (fault !== "none" && wanted === undefined) throw new Error(`no such fault: ${fault}`);
      const mine = [wanted ?? []].flat().filter((one) => file.endsWith(`/apps/mobile/src/${one.file}`));
      return mine.reduce((text, one) => {
        const parts = text.split(one.from);
        if (parts.length !== 2) throw new Error(`fault ${fault}: ${parts.length - 1} places`);
        // The proof that it was loaded, kept in a file: a test's own spy may swallow the console.
        fs.appendFileSync(path.join(__dirname, "loaded.txt"), `${fault} put in ${one.file}\n`);
        return parts.join(one.to);
      }, source);
    };
    return {
      canInstrument: false,
      getCacheKey: (source, file, rest) => `${real.getCacheKey(source, file, rest)}-${fault}`,
      process: (source, file, rest) => real.process(change(source, file), file, rest),
    };
  },
};
