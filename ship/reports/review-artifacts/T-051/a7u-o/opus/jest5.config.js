// Review only: jest.config.js (my own probes) with this review's list of faults.
const path = require("node:path");
const base = require("./jest.config.js");
const swap = (value) => (Array.isArray(value) && /faulty\.js$/.test(value[0]) ? [path.join(__dirname, "faulty5.js"), value[1]] : value);
module.exports = { ...base, cacheDirectory: path.join(__dirname, "cache", "none"), transform: Object.fromEntries(Object.entries(base.transform).map(([key, value]) => [key, swap(value)])) };
