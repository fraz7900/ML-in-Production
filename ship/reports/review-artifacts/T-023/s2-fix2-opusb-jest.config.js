const path = require("path");
const W = path.resolve(__dirname, "../..");
const which = process.env.OPUSB_TREE || "head";
module.exports = {
  preset: "jest-expo",
  rootDir: W + "/projects/yaarian/apps/mobile",
  roots: [W + "/data/opusb/" + which + "/mobile/__tests__"],
  modulePaths: [W + "/projects/yaarian/apps/mobile/node_modules", W + "/projects/yaarian/node_modules"],
};
