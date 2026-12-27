const path = require("node:path");
const rootDir = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const preset = require("../../projects/yaarian/node_modules/jest-expo/jest-preset.js");

const transform = Object.fromEntries(Object.entries(preset.transform).map(([pattern, value]) => {
  const [inner, options] = Array.isArray(value) ? value : [value, {}];
  return [pattern, inner.includes("babel-jest")
    ? [path.join(__dirname, "fault-transform.cjs"), { inner, options, fault: process.env.OUTBOX_FAULT }]
    : value];
}));
module.exports = { ...preset, rootDir, transform };
