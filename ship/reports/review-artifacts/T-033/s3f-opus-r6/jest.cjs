// MUT=<name>: one deliberate fault (mutate.cjs). Never writes into the app's files.
const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/projects/yaarian";
const NM = `${ROOT}/node_modules`;
const preset = require(`${NM}/jest-expo/jest-preset`);
const MOBILE = `${ROOT}/apps/mobile`;

module.exports = {
  ...preset,
  rootDir: __dirname,
  roots: [__dirname, MOBILE],
  modulePaths: [NM],
  testPathIgnorePatterns: ["/node_modules/"],
  testMatch: ["<rootDir>/**/*.test.ts", `${MOBILE}/__tests__/t033-s3*.test.ts`],
  moduleNameMapper: { ...preset.moduleNameMapper, "^@app/(.*)$": `${MOBILE}/$1`, "^react$": `${NM}/react`, "^react/(.*)$": `${NM}/react/$1` },
  cacheDirectory: `${__dirname}/.cache-${process.env.MUT ?? "none"}`,
  transform: { ...preset.transform, "\\.[jt]sx?$": `${__dirname}/mutate.cjs` },
};
