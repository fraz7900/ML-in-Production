const { createRequire } = require("node:module");
const path = require("node:path");
const fromApp = createRequire(path.resolve(__dirname, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/node_modules/jest-expo/package.json"));
const FAULTS = require("./faults.js");

module.exports = {
  createTransformer({ inner, options, fault }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    const change = (source, file) => {
      const wanted = FAULTS[fault];
      if (fault !== "none" && wanted === undefined) throw new Error(`no such fault: ${fault}`);
      const mine = [wanted ?? []].flat().filter((one) => file.endsWith(one.file === "App.tsx" ? "/apps/mobile/App.tsx" : one.file.startsWith("@test:") ? `/__tests__/${one.file.slice(6)}` : `/src/${one.file}`));
      return mine.reduce((text, one) => {
        if (fault === "original") {
          console.error("using 5bc63404 ProfileScreen.tsx");
          return require("fs").readFileSync(__dirname+"/before.txt","utf8");
        }
        const parts = text.split(one.from);
        if (parts.length !== 2) throw new Error(`fault ${fault}: ${parts.length - 1} places`);
        console.error(`fault ${fault} put in ${one.file}`);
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
