// Runs data/s2rev/repro against the mobile app at this worktree's head. Run from projects/yaarian/apps/mobile:
//   npx jest -c ../../../../data/s2rev/jest.repro.config.js
const path = require("path");
const W = path.resolve(__dirname, "../..");
module.exports = {
  preset: "jest-expo",
  rootDir: W + "/projects/yaarian/apps/mobile",
  roots: [W + "/data/s2rev/repro"],
  modulePaths: [W + "/projects/yaarian/apps/mobile/node_modules", W + "/projects/yaarian/node_modules"],
};
