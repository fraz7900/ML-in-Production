/** The app's own preset for a scratch copy; only the packages come from the reviewed folder. COPY picks the copy (app or fixed). */
const NM = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/node_modules";
const preset = require(`${NM}/jest-expo/jest-preset`);

module.exports = {
  ...preset,
  rootDir: `${__dirname}/${process.env.COPY ?? "app"}`,
  modulePaths: [NM],
  // One React for the app and the renderer.
  moduleNameMapper: { ...preset.moduleNameMapper, "^react$": `${NM}/react`, "^react/(.*)$": `${NM}/react/$1` },
  cacheDirectory: `${__dirname}/.cache`,
  transform: {
    ...preset.transform,
    "\\.[jt]sx?$": [
      `${NM}/babel-jest`,
      { configFile: false, babelrc: false, presets: [`${NM}/babel-preset-expo`], caller: { name: "metro", bundler: "metro", platform: "ios" } },
    ],
  },
};
