// Review only: the faults that the slice's tests do not notice, over my own probes; ONE jest run, own cache folders.
const path = require("node:path");
const all = require("./faults.config.js");
const base = require("./jest.config.js");
const WANTED = ["none", "guardFirstTimeOnly", "olderFailureSpeaks", "saidAtTheTap", "appDoesNotWait"];
module.exports = {
  projects: all.projects.filter(({ displayName }) => WANTED.includes(displayName)).map((project) => ({
    ...project, roots: base.roots, testMatch: ["**/t053-s2a3-opus-r2/(screen2|older|app2).probe.test.ts"],
  })),
};
