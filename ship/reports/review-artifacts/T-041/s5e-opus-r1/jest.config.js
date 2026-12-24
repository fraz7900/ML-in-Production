// T-041 S5e, Opus round 1. Run from projects/yaarian/apps/mobile with --config <this file> --runInBand.
const path = require("node:path");

const mobile = process.env.S5E_MOBILE ?? path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const own = path.join(__dirname, "cases");
module.exports = {
  preset: "jest-expo",
  rootDir: mobile,
  roots: [mobile, own],
  modulePathIgnorePatterns: ["<rootDir>/data/"],
  testMatch: [`${own}/*.test.ts`, `${mobile}/__tests__/*.test.ts`],
  modulePaths: [path.join(mobile, "node_modules"), path.join(mobile, "../../node_modules")],
  moduleNameMapper: {
    "^@mobile/(.*)$": `${mobile}/$1`,
    // One React for the app and for the hoisted test renderer.
    "^react$": path.join(mobile, "node_modules/react"),
    "^react/(.*)$": path.join(mobile, "node_modules/react/$1"),
  },
  cacheDirectory: path.join(__dirname, "cache"),
};
