// Review only: many.config.js for this review's list of faults.
const path = require("node:path");
if (process.env.FAULTS === "all4") process.env.FAULTS = Object.keys(require("./faults4.js")).filter((name) => !name.startsWith("fix")).join(",");
const base = require("./many.config.js");
const swap = (value) => (Array.isArray(value) && /faulty\.js$/.test(value[0]) ? [path.join(__dirname, "faulty4.js"), value[1]] : value);
module.exports = {
  ...base,
  projects: base.projects.map((one) => ({ ...one, transform: Object.fromEntries(Object.entries(one.transform).map(([key, value]) => [key, swap(value)])) })),
};
