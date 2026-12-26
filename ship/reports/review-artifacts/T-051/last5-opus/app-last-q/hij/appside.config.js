// Review only: the APP'S OWN tests, with the app's own preset and no change of modules; each fault is a project with its own cache.
const path = require("node:path");
const mine = require("./many.config.js");
const app = path.resolve(__dirname, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile");
const preset = require(path.resolve(app, "../../node_modules/jest-expo/jest-preset.js"));
module.exports = { projects: mine.projects.map((one) => ({ ...one, roots: [app], moduleNameMapper: preset.moduleNameMapper, modulePaths: [], cacheDirectory: `${one.cacheDirectory}-app` })) };
