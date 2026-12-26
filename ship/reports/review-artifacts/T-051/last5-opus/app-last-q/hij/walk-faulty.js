// Review only: as faulty.js, for the walk. `react: "app"` turns the walk's own mock of React to the app's copy.
const { createRequire } = require("node:module");
const path = require("node:path");
const fromApp = createRequire(path.resolve(__dirname, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/node_modules/jest-expo/package.json"));
const FAULTS = require("./walk-faults.js");

module.exports = {
  createTransformer({ inner, options, fault, react, app }) {
    const loaded = fromApp(inner);
    const real = (loaded.default ?? loaded).createTransformer(options);
    const wanted = fault === "none" ? [] : FAULTS[fault];
    if (wanted === undefined) throw new Error(`no such fault: ${fault}`);
    const change = (source, file) => {
      let text = source;
      if (file.endsWith("joined/walk.test.ts")) text = text.replace('join(__dirname, "../src/screens")', JSON.stringify(path.join(app, "src/screens")));
      if (/\/joined\//.test(file)) {
        // The three files lie elsewhere than in the app: their imports are turned to the app's.
        const root = path.resolve(app, "../..");
        text = text
          .replaceAll('"../test-support/realApp/', '"./realApp/')
          .replaceAll('"../../src/', `"${app}/src/`).replaceAll('"../src/', `"${app}/src/`)
          .replaceAll('"../../App"', `"${app}/App"`)
          .replaceAll('"../fixtures"', `"${app}/test-support/fixtures"`).replaceAll('"../storageFakes"', `"${app}/test-support/storageFakes"`)
          .replaceAll('"../../../../node_modules/', `"${root}/node_modules/`);
      }
      if (react === "app" && file.endsWith("realApp/mount.ts")) {
        const from = 'jest.requireActual("../../../../node_modules/react")';
        if (!text.includes(from)) throw new Error("no mock of React");
        text = text.replace(from, `jest.requireActual(${JSON.stringify(path.join(app, "node_modules/react"))})`);
      }
      return [wanted].flat().filter((one) => file.endsWith(`/apps/mobile/${one.file}`) || file.endsWith(`joined/${one.file}`)).reduce((all, one) => {
        const parts = all.split(one.from);
        if (parts.length !== 2) throw new Error(`fault ${fault}: ${parts.length - 1} places`);
        process.stderr.write(`fault ${fault} put in ${one.file}\n`);
        return parts.join(one.to);
      }, text);
    };
    return {
      canInstrument: false,
      getCacheKey: (source, file, rest) => `${real.getCacheKey(source, file, rest)}-${fault}-${react}`,
      process: (source, file, rest) => real.process(change(source, file), file, rest),
    };
  },
};
