// Review only: the same probes over the source BEFORE A7g (39e70e17), a copy under copies/base. Nothing tracked is touched.
const path = require("node:path");
const head = require("./jest.config.js");
const base = path.join(__dirname, "copies/base/projects/yaarian/apps/mobile");
module.exports = {
  ...head,
  moduleNameMapper: { ...head.moduleNameMapper, "^\\.\\./\\.\\./projects/yaarian/apps/mobile/(.*)$": `${base}/$1` },
  modulePathIgnorePatterns: [],
  testPathIgnorePatterns: ["/node_modules/", "/copies/"],
  roots: [__dirname],
  cacheDirectory: path.join(__dirname, "cache", "base-39e70e17"),
};
