// Review only: the same probe over an older source (OLD=old1 is 33f847da, OLD=old2 is 9c3f2cbf), a copy under copies/.
const path = require("node:path");
const head = require("./jest.config.js");
const app = path.resolve(__dirname, "../../../projects/yaarian/apps/mobile");
const base = path.join(__dirname, "copies", process.env.OLD, "projects/yaarian/apps/mobile");
module.exports = {
  ...head,
  moduleNameMapper: {
    ...head.moduleNameMapper,
    "^\\.\\./\\.\\./projects/yaarian/apps/mobile/(.*)$": `${base}/$1`,
    "^\\.\\./\\.\\./\\.\\./\\.\\./node_modules/react$": path.join(app, "../../node_modules/react"),
  },
  modulePathIgnorePatterns: [],
  testPathIgnorePatterns: ["/node_modules/", "/copies/"],
  roots: [__dirname],
  cacheDirectory: path.join(__dirname, "cache", `base-${process.env.OLD}`),
};
