// Run from projects/yaarian/apps/mobile: npx jest --maxWorkers=2 --config <this file> [paths]
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const preset = require(`${root}/projects/yaarian/node_modules/jest-expo/jest-preset.js`);

const transform = Object.fromEntries(
  Object.entries(preset.transform).map(([pattern, value]) => [
    pattern,
    (Array.isArray(value) ? value[0] : value).includes("babel-jest") ? `${root}/data/s4e-opus-r2/mutate-transform.js` : value,
  ]),
);

module.exports = {
  ...preset,
  rootDir: `${root}/projects/yaarian/apps/mobile`,
  roots: [`${root}/projects/yaarian/apps/mobile`, `${root}/data/s4e-opus-r2`],
  moduleDirectories: ["node_modules", `${root}/projects/yaarian/apps/mobile/node_modules`, `${root}/projects/yaarian/node_modules`],
  cacheDirectory: `${root}/data/s4e-opus-r2/jest-cache`,
  transform,
};
