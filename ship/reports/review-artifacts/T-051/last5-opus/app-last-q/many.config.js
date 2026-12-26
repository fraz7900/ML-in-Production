// Review only: FAULTS=a,b,c TESTS=<regex of paths>; each fault is a project; the reporter prints one line for each.
// APPSIDE=1: the app's own tests with the app's own preset. Without it: the probes of this folder.
const path = require("node:path");
const names = process.env.FAULTS === "all" ? Object.keys(require("./faults.js")) : (process.env.FAULTS || "none").split(",");
const one = (fault) => {
  process.env.FAULT = fault;
  delete require.cache[require.resolve("./jest.config.js")];
  const base = require("./jest.config.js");
  const { testMatch, reporters, ...rest } = base;
  void testMatch; void reporters;
  return { ...rest, id: "app-last-q", displayName: fault, testRegex: [process.env.TESTS], testMatch: undefined, cacheDirectory: path.join(__dirname, "cache", process.env.APPSIDE === "1" ? "many-app" : "many") };
};
module.exports = {
  projects: names.map((name) => Object.fromEntries(Object.entries(one(name)).filter(([, value]) => value !== undefined))),
  reporters: [path.join(__dirname, "reporter.js")],
};
