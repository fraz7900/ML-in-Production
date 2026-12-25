// The app's own e2e config, with my transform around babel-jest and a cache folder of my own.
const path = require("node:path");
const mobile = path.resolve(__dirname, "../../../projects/yaarian/apps/mobile");
const own = require(path.join(mobile, "e2e/jest.config.cjs"));
module.exports = {
  ...own,
  rootDir: mobile,
  cacheDirectory: path.resolve(__dirname, "../cache/jest"),
  transform: Object.fromEntries(Object.entries(own.transform).map(([pattern, value]) =>
    [pattern, Array.isArray(value) ? [path.join(__dirname, "e2e-transform.cjs"), { real: value[0], options: value[1] }] : value])),
};
