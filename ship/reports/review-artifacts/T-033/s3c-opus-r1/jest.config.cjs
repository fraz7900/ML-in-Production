/** S3C_APP: the mobile folder under test (the reviewed head by default, or a changed copy inside data/). */
const HERE = __dirname;
const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian";
const APP = process.env.S3C_APP || `${ROOT}/apps/mobile`;
const NM = `${ROOT}/node_modules`;

module.exports = {
  rootDir: HERE,
  roots: [HERE],
  testMatch: [`${HERE}/*.test.tsx`],
  testEnvironment: `${HERE}/env.cjs`,
  cacheDirectory: `${HERE}/.cache`,
  modulePaths: [NM],
  haste: { enableSymlinks: false },
  transform: {
    "\\.[jt]sx?$": [`${NM}/babel-jest`, { configFile: false, babelrc: false, presets: [`${NM}/babel-preset-expo`] }],
  },
  transformIgnorePatterns: ["/node_modules/(?!expo/|react-native-safe-area-context/)"],
  moduleFileExtensions: ["tsx", "ts", "js", "cjs", "json"],
  moduleNameMapper: {
    "^@app/(.*)$": `${APP}/$1`,
    "^@support/(.*)$": `${ROOT}/apps/mobile/test-support/$1`,
    "^react$": `${NM}/react`,
    "^react/(.*)$": `${NM}/react/$1`,
    "^react-native$": `${HERE}/reactNative.tsx`,
  },
};
