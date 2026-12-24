const NM = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/node_modules";
const preset = require(`${NM}/jest-expo/jest-preset`);
const copy = process.env.COPY ?? "app";
const others = ["app", "old", "fixed", "mutant"].filter((name) => name !== copy);

module.exports = {
  ...preset,
  rootDir: __dirname, roots:[__dirname,"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/apps/mobile"],
  modulePaths: [NM],
  modulePathIgnorePatterns: others.map((name) => `<rootDir>/${name}/`),
  testMatch: ["<rootDir>/*.test.ts","/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/apps/mobile/__tests__/t033-*.test.ts"],
  moduleNameMapper: { ...preset.moduleNameMapper, "^@app/(.*)$": `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/apps/mobile/$1`, "^react$": `${NM}/react`, "^react/(.*)$": `${NM}/react/$1` },
  cacheDirectory: `${__dirname}/.cache-${copy}`,
  transform: {
    ...preset.transform,
    "\\.[jt]sx?$": [
      `${NM}/babel-jest`,
      { configFile: false, babelrc: false, presets: [`${NM}/babel-preset-expo`], caller: { name: "metro", bundler: "metro", platform: "ios" } },
    ],
  },
};
