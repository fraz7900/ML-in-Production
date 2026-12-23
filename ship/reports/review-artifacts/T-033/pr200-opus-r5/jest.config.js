// Runs these tests from data/ without copying them into the app. From projects/yaarian/apps/mobile:
//   npx jest --runInBand --config ../../../../data/pr200-opus-r5-tests/jest.config.js
const path = require("path");
const app = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
module.exports = {
  preset: "jest-expo",
  rootDir: app,
  roots: [app, __dirname],
  testMatch: [path.join(__dirname, "*.test.ts")],
  modulePaths: [path.join(app, "node_modules"), path.resolve(app, "../../node_modules")],
  moduleNameMapper: { "^\\.\\./(src|test-support)/(.*)$": path.join(app, "$1/$2") },
};
