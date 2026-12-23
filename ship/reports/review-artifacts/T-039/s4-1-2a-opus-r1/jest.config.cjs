// Review scratch: runs the probes in this folder with the app's own jest preset; the app itself is not changed.
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const app = path.join(root, "projects/yaarian/apps/mobile");
const modules = path.join(root, "projects/yaarian/node_modules");
module.exports = {
  preset: "jest-expo",
  rootDir: app,
  roots: [app, __dirname],
  testMatch: [path.join(__dirname, "**/*.probe.test.ts")],
  modulePaths: [modules],
  cacheDirectory: path.join(__dirname, "jest-cache"),
  maxWorkers: 2,
};
