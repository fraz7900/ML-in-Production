/** Runs the tests on the top level of this folder against a scratch copy: COPY=app (4ab81c1e, default), old (a37a6c4d) or fixed. */
const NM = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/node_modules";
const preset = require(`${NM}/jest-expo/jest-preset`);
const copy = process.env.COPY ?? "app";
const others = ["app", "old", "fixed", "mutant"].filter((name) => name !== copy);

module.exports = {
  ...preset,
  rootDir: __dirname,
  modulePaths: [NM],
  modulePathIgnorePatterns: others.map((name) => `<rootDir>/${name}/`),
  testMatch: ["<rootDir>/*.test.ts", `<rootDir>/${copy}/__tests__/**/*.test.ts`],
  moduleNameMapper: { ...preset.moduleNameMapper, "^@app/(.*)$": `<rootDir>/${copy}/$1`, "^react$": `${NM}/react`, "^react/(.*)$": `${NM}/react/$1` },
  cacheDirectory: `${__dirname}/.cache-${copy}`,
  transform: {
    ...preset.transform,
    "\\.[jt]sx?$": [
      `${NM}/babel-jest`,
      { configFile: false, babelrc: false, presets: [`${NM}/babel-preset-expo`], caller: { name: "metro", bundler: "metro", platform: "ios" } },
    ],
  },
};
