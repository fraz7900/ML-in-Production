const path = require("node:path");
const base = require("./jest.config.js");
const preset = require("../../projects/yaarian/node_modules/jest-expo/jest-preset.js");

const wrapper = path.join(__dirname, "mutate-transform.js");
const transform = Object.fromEntries(
  Object.entries(preset.transform).map(([pattern, value]) => [pattern, pattern === "\\.[jt]sx?$" ? wrapper : value]),
);
module.exports = { ...base, transform, cacheDirectory: path.join(__dirname, "cache-fault") };
