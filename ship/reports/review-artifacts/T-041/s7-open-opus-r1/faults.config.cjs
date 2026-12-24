// One jest run, one project for each fault (SLICE=p2|p3|p5, ONLY=name,name), each with its own cache folder. The projects share
// one pool of workers, so it is one test run on the computer. `<slice>-none` is the control without a fault.
const { join } = require("node:path");

const slice = process.env.SLICE;
process.env.SLICE = slice;
const base = require("./jest.config.cjs");
const faults = require("./faults.cjs");

const TESTS = { p2: "(practiceJoin|practiceScreen|callController|callLayer|callOverlay|safety)[^/]*", p3: "ask[^/]*", p5: "practiceAnswer[^/]*" };
const names = process.env.ONLY ? process.env.ONLY.split(",") : [`${slice}-none`, ...Object.keys(faults).filter((key) => key.startsWith(`${slice}-`))];
const { watchPlugins, ...rest } = base;

module.exports = {
  rootDir: base.rootDir,
  projects: names.map((name) => ({
    ...rest,
    displayName: name,
    roots: [base.rootDir],
    testMatch: undefined,
    testRegex: [`/__tests__/${TESTS[slice]}\\.test\\.tsx?$`],
    transform: Object.fromEntries(
      Object.entries(base.transform).map(([pattern, entry]) => [pattern, Array.isArray(entry) && entry[0].endsWith("transform.cjs") ? [entry[0], { ...entry[1], fault: name.endsWith("-none") ? null : name }] : entry]),
    ),
    cacheDirectory: join(__dirname, "cache", name),
  })),
};
