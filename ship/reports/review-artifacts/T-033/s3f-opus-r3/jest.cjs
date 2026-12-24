// COPY=head (default): the reviewed files. COPY=old: src and test-support of 988083c7 in ./old. MUT=<name>: one deliberate fault.
const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/projects/yaarian";
const NM = `${ROOT}/node_modules`;
const preset = require(`${NM}/jest-expo/jest-preset`);
const copy = process.env.COPY ?? "head";
const MOBILE = copy === "old" ? `${__dirname}/old/projects/yaarian/apps/mobile` : `${ROOT}/apps/mobile`;

module.exports = {
  ...preset,
  rootDir: __dirname,
  roots: [__dirname, MOBILE],
  modulePaths: [NM],
  modulePathIgnorePatterns: copy === "old" ? [] : ["<rootDir>/old/"],
  testPathIgnorePatterns: ["/node_modules/", "<rootDir>/old/"],
  testMatch: ["<rootDir>/*.test.ts", `${ROOT}/apps/mobile/__tests__/t033-s3f-*.test.ts`],
  moduleNameMapper: { ...preset.moduleNameMapper, "^@app/(.*)$": `${MOBILE}/$1`, "^react$": `${NM}/react`, "^react/(.*)$": `${NM}/react/$1` },
  cacheDirectory: `${__dirname}/.cache-${copy}-${process.env.MUT ?? "none"}`,
  transform: { ...preset.transform, "\\.[jt]sx?$": `${__dirname}/mutate.cjs` },
};
