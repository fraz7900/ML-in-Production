// Review only: A7e's walk. JOINED=1: its three files (copies in joined/) over the source that is checked out (A7f2), a
// join in memory. Without it: the walk of the checkout. FAULTS: names of walk-faults.js, each a project with its own
// cache. REACT=app: the app's pinned React 19.3.0 instead of the root's 19.3.1.
const path = require("node:path");
const base = require("./jest.config.js");
const here = __dirname;
const root = path.resolve(here, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian");
const app = path.join(root, "apps/mobile");
const { FAULTS = "none", JOINED, REACT = "root" } = process.env;
const preset = require(path.join(root, "node_modules/jest-expo/jest-preset.js"));
module.exports = {
  projects: FAULTS.split(",").map((fault) => ({
    ...preset,
    displayName: fault,
    rootDir: app,
    roots: JOINED ? [app, path.join(here, "joined")] : [app],
    modulePaths: [path.join(app, "node_modules"), path.join(root, "node_modules")],
    moduleNameMapper: { ...preset.moduleNameMapper, ...(REACT === "app" || JOINED ? { "^react$": path.join(REACT === "app" ? app : root, "node_modules/react"), "^react/(.*)$": path.join(REACT === "app" ? app : root, "node_modules/react/$1") } : {}) },
    transform: Object.fromEntries(
      Object.entries(base.transform).map(([pattern, value]) =>
        [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [path.join(here, "walk-faulty.js"), { ...value[1], fault, react: REACT, app }] : value]),
    ),
    testMatch: ["**/walk.test.ts"],
    cacheDirectory: path.join(here, "cache", `walk-${JOINED ? "joined" : "own"}-${REACT}-${fault}`),
  })),
};
