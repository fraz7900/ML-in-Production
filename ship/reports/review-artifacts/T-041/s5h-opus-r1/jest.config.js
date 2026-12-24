// Scratch config for the app at 9338b127 (another worktree, read only): cache in this folder, at most one planted fault (S5E_FAULT).
const app = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/apps/mobile";
const preset = require(`${app}/../../node_modules/jest-expo/jest-preset.js`);
const [babel, options] = preset.transform["\\.[jt]sx?$"];
module.exports = {
  ...preset,
  rootDir: app,
  roots: [`${app}/__tests__`, __dirname],
  testMatch: [`${app}/__tests__/**/*.test.ts`, `${__dirname}/*.app.ts`],
  modulePaths: [`${app}/node_modules`, `${app}/../../node_modules`],
  cacheDirectory: `${__dirname}/jest-cache-${process.env.S5E_FAULT || "none"}`,
  transform: { ...preset.transform, "\\.[jt]sx?$": [`${__dirname}/mutate.js`, { babel, options }] },
};
