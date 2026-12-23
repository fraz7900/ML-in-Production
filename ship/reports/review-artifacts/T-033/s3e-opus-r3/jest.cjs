/** Runs the test files on the top level of this folder against a scratch copy of the app. COPY picks it (app or fixed). */
const NM = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/node_modules";
const preset = require(`${NM}/jest-expo/jest-preset`);
const copy = process.env.COPY ?? "app";
const other = copy === "app" ? "fixed" : "app";

module.exports = {
  ...preset,
  rootDir: __dirname,
  modulePaths: [NM],
  modulePathIgnorePatterns: [`<rootDir>/${other}/`],
  testMatch: ["<rootDir>/*.test.ts", `<rootDir>/${copy}/__tests__/**/*.test.ts`],
  // One React for the app and the renderer; "@app" is the chosen copy.
  moduleNameMapper: { ...preset.moduleNameMapper, "^@app/(.*)$": `<rootDir>/${copy}/$1`, "^react$": `${NM}/react`, "^react/(.*)$": `${NM}/react/$1` },
  cacheDirectory: `${__dirname}/.cache`,
  transform: {
    ...preset.transform,
    "\\.[jt]sx?$": [
      `${NM}/babel-jest`,
      { configFile: false, babelrc: false, presets: [`${NM}/babel-preset-expo`], caller: { name: "metro", bundler: "metro", platform: "ios" } },
    ],
  },
};
