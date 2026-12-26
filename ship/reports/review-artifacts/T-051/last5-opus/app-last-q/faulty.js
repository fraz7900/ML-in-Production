// Review only: babel-jest with a fault put into the source in memory. The file on disk is never changed.
// Only a file that a fault touches gets a cache entry of its own, so many faults share the rest.
const { createRequire } = require("node:module");
const path = require("node:path");
const fromApp = createRequire(path.resolve(__dirname, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/node_modules/jest-expo/package.json"));
const FAULTS = require("./faults.js");

module.exports = {
  createTransformer({ inner, options, fault }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    if (fault !== "none" && FAULTS[fault] === undefined) throw new Error(`no such fault: ${fault}`);
    const mine = (file) =>
      [FAULTS[fault] ?? []].flat().filter((one) => file.endsWith(one.file === "App.tsx" ? "/apps/mobile/App.tsx" : `/apps/mobile/src/${one.file}`));
    const change = (source, file) =>
      mine(file).reduce((text, one) => {
        const parts = text.split(one.from);
        if (parts.length !== 2) throw new Error(`fault ${fault}: ${parts.length - 1} places in ${one.file}`);
        process.stderr.write(`fault ${fault} put in ${one.file}\n`);
        return parts.join(one.to);
      }, source);
    return {
      canInstrument: false,
      getCacheKey: (source, file, rest) => {
        const wrong = mine(file);
        const key = real.getCacheKey(source, file, { ...rest, configString: "app-last-q" });
        // process.pid: a fault is put in anew in every run, so its line is always printed.
        return wrong.length === 0 ? key : `${key}-${fault}-${process.pid}`;
      },
      process: (source, file, rest) => real.process(change(source, file), file, rest),
    };
  },
};
