// Review only: babel-jest with one fault put into the source in memory; the file on disk is never changed.
const { createRequire } = require("node:module");
const path = require("node:path");
const fromApp = createRequire(path.resolve(__dirname, "../../projects/yaarian/node_modules/jest-expo/package.json"));
const FAULTS = require("./faults.js");
module.exports = {
  createTransformer({ inner, options, fault }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    if (fault !== "none" && FAULTS[fault] === undefined) throw new Error(`no such fault: ${fault}`);
    const mine = (file) => (FAULTS[fault] ?? []).filter((one) => file.endsWith(`/apps/mobile/src/${one.file}`));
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
        const key = real.getCacheKey(source, file, { ...rest, configString: "a7u-O" });
        return mine(file).length === 0 ? key : `${key}-${fault}-${process.pid}`;
      },
      process: (source, file, rest) => real.process(change(source, file), file, rest),
    };
  },
};
