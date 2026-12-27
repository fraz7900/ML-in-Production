// node data/srv5/faults.mjs <label> [id...]: plants one fault at a time, runs its cases, puts the files back.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const src = `${root}projects/yaarian/services/backend/src/`;
const J = "j5a-together.test.ts";

const throwsInBuild = ["export function buildApp(options: Options = {}) {\n",
  'export function buildApp(options: Options = {}) {\n  if (options) throw new Error("planted: buildApp");\n'];
const keepSuite = ["  return { pool, config: readConfig(", "  (globalThis as any).srv5Pool = pool;\n  return { pool, config: readConfig("];
// Appended to the test file: what the case before it left behind.
const observer = `
it("srv5 observer: nothing is left behind", () => {
  expect({ fakeTimers: vi.isFakeTimers(), pingSpy: vi.isMockFunction(Redis.prototype.ping),
    jobSpy: vi.isMockFunction(smallClean.startSmallClean), intervalSpy: vi.isMockFunction(globalThis.setInterval),
    poolOpen: !(globalThis as any).srv5Pool.ended })
    .toEqual({ fakeTimers: false, pingSpy: false, jobSpy: false, intervalSpy: false, poolOpen: false });
});
`;
const sync = (pattern) => ({ run: `${pattern}|srv5 observer`,
  edits: { "app.ts": [throwsInBuild], "test-db.ts": [keepSuite] }, append: observer });
const startNeverSettles = ["  const start = async (): Promise<void> => {\n    if (options.maintenance) {\n",
  "  const start = async (): Promise<void> => {\n    if (options.maintenance) {\n      await new Promise(() => undefined);\n"];
const throwsHalfWay = ["await app.ready();\n", 'await app.ready();\n      throw new Error("planted half-way");\n'];
const hangingClose = ['return { close: async () => { await job.close(); told("small cleaning"); } };',
  "return { close: () => new Promise<void>(() => undefined) };"];
const closed = "const closedJobs = await Promise.allSettled([smallClean?.close(), eraseLoop?.close()]);";

const secondClose = (run) => ({ run, edits: { "app.ts": [["\n  return app;\n", [
  "",
  "  if (options.maintenance) {",
  "    const close = app.close.bind(app);",
  "    let closes = 0;",
  '    app.close = (() => ++closes === 2 ? Promise.reject(new Error("planted: second close")) : close()) as typeof app.close;',
  "  }",
  "  return app;",
  "",
].join("\n")]] } });

export const faults = {
  // F-T-051-655: the real error must show, and the cases after must still pass.
  "655-601-start-hangs": { run: "601:", edits: { "app.ts": [startNeverSettles] } },
  "655-602-start-hangs": { run: "602:", edits: { "app.ts": [startNeverSettles] } },
  "655-610-start-hangs": { run: "610:", edits: { "app.ts": [startNeverSettles] } },
  "655-601-close-hangs": { run: "601:", edits: { [J]: [hangingClose] } },
  "655-601-throws-close-hangs": { run: "", edits: { [J]: [throwsHalfWay, hangingClose] } },
  // F-T-051-660
  "660-sync-601": sync("601:"),
  "660-sync-602": sync("602:"),
  "660-sync-610": sync("610:"),
  // F-T-051-661 and 662
  "661-unused-pool": { run: "601:", edits: { "app.ts": [["    await readyPool.end();\n", ""]] } },
  "662-late-throw": { run: "610:", edits: { "app.ts": [["      noticeTimer.unref();\n",
    '      noticeTimer.unref();\n      if (options.pool) throw new Error("planted after the ping");\n']] } },
  // A close that fails although the case does not say so: the second call of app.close() rejects.
  "close2-601": secondClose("601:"),
  "close2-602": secondClose("602:"),
  "close2-610": secondClose("610:"),
  // srv4b's faults, which still have to turn their case red.
  "old-591": { file: "app", run: "591:", edits: { "app.ts": [
    ["      if (closing) return;\n      timer = setInterval", "      timer = setInterval"],
    ["      await redis.ping().catch(", "      if (closing) return;\n      await redis.ping().catch("]] } },
  "old-602": { run: "602:", edits: { "app.ts": [["      if (closing) return;\n      timer = setInterval", "      timer = setInterval"],
    ["      if (!closeRequested) {\n", "      if (true) {\n"]] } },
  "old-610": { run: "610:", edits: { "app.ts": [["    clearInterval(noticeTimer);\n", ""]] } },
  "old-601-in-turn": { run: "601:", edits: { "app.ts": [[closed,
    "await smallClean?.close();\n    await eraseLoop?.close();\n    const closedJobs: PromiseSettledResult<void>[] = [];"]] } },
  "old-601-not-told": { run: "601:", edits: { "app.ts": [['      if (job.status === "rejected") throw job.reason;\n', ""]] } },
  "old-601-all": { run: "601:", edits: { "app.ts": [[closed,
    "await Promise.all([smallClean?.close(), eraseLoop?.close()]);\n    const closedJobs: PromiseSettledResult<void>[] = [];"]] } },
};

const [label, ...wanted] = process.argv.slice(2);
const env = { ...process.env, YAARIAN_DB_TESTS: "1", DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_srv5_test" };
delete env.DATABASE_URL;
delete env.REDIS_URL;

for (const [id, fault] of Object.entries(faults)) {
  if (wanted.length && !wanted.some((part) => id.startsWith(part))) continue;
  const originals = new Map();
  const changed = new Map();
  for (const file of new Set([...Object.keys(fault.edits), ...(fault.append ? [J] : [])])) {
    originals.set(file, readFileSync(src + file, "utf8"));
    let text = originals.get(file);
    for (const [from, to] of fault.edits[file] ?? []) {
      if (text.split(from).length !== 2) throw new Error(`${id}: not exactly once in ${file}: ${from}`);
      text = text.replace(from, () => to);
    }
    changed.set(file, file === J && fault.append ? text + fault.append : text);
  }
  let result;
  const started = Date.now();
  try {
    for (const [file, text] of changed) writeFileSync(src + file, text);
    result = spawnSync(process.execPath, [`${root}projects/yaarian/node_modules/vitest/vitest.mjs`, "run", "--config",
      `${root}data/srv5/vitest.config.mjs`, "--reporter=verbose", `src/${fault.file ?? "j5a-together"}.test.ts`,
      ...(fault.run ? ["-t", fault.run] : [])], { cwd: root, env, encoding: "utf8", timeout: 300_000 });
  } finally {
    for (const [file, text] of originals) writeFileSync(src + file, text);
  }
  const output = `${result.stdout}${result.stderr}`.replace(/\x1b\[[0-9;]*m/g, "");
  writeFileSync(`${root}data/srv5/logs/fault-${label}-${id}.txt`, output);
  const cases = output.split("\n").filter((line) => /^\s*[✓×] /.test(line))
    .map((line) => line.trim().replace(/^([✓×]) .*? > |^([✓×]) /, "$1$2 ").replace(/^([✓×]) (\S+ \S+ \S+).*?( \d+ms)?$/, "$1 $2$3"));
  const messages = [...new Set(output.split("\n").filter((line) => /^\s*(\w*Error|AssertionError)\b.*:/.test(line))
    .map((line) => line.trim().slice(0, 110)))];
  const summary = `${id}: exit=${result.status} ${((Date.now() - started) / 1000).toFixed(0)} s\n  ${cases.join("\n  ")}\n  `
    + messages.slice(0, 6).join("\n  ");
  console.log(summary);
  appendFileSync(`${root}data/srv5/logs/faults-${label}.txt`, `${summary}\n`);
}
