// Review only: the same settings as the probes, with this folder as the root (loader-orders.test.ts).
const base = require("./app-last-q/jest.config.js");
module.exports = { ...base, roots: [base.rootDir, __dirname], testMatch: ["**/last4-opus/*.test.ts"] };
