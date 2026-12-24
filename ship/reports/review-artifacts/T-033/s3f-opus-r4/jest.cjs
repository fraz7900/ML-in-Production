// COPY=head (default): the reviewed files. COPY=old: 988083c7. COPY=pre: 33d37c8c. MUT=<name>: one deliberate fault (mutate.cjs).
const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/projects/yaarian";
const NM = `${ROOT}/node_modules`;
const preset = require(`${NM}/jest-expo/jest-preset`);
const copy = process.env.COPY ?? "head";
const MOBILE = copy === "head" ? `${ROOT}/apps/mobile` : `${__dirname}/${copy}/projects/yaarian/apps/mobile`;

module.exports = {
  ...preset,
  rootDir: __dirname,
  roots: [__dirname, MOBILE],
  modulePaths: [NM],
  modulePathIgnorePatterns: ["old", "pre"].filter((name) => name !== copy).map((name) => `<rootDir>/${name}/`),
  testPathIgnorePatterns: ["/node_modules/"],
  testMatch: ["<rootDir>/*.test.ts", "<rootDir>/opus/*.test.ts", "<rootDir>/astra/*.test.ts", `${MOBILE}/__tests__/t033-s3f-*.test.ts`],
  moduleNameMapper: { ...preset.moduleNameMapper, "^@app/(.*)$": `${MOBILE}/$1`, "^react$": `${NM}/react`, "^react/(.*)$": `${NM}/react/$1` },
  cacheDirectory: `${__dirname}/.cache-${copy}-${process.env.MUT ?? "none"}`,
  transform: { ...preset.transform, "\\.[jt]sx?$": `${__dirname}/mutate.cjs` },
};
