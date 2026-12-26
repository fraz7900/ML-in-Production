// One fault at a time, nothing tracked is changed. From services/backend: node ../../../../data/j3i-o/run.mjs [name...]
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const BACKEND = process.cwd();
for (const dir of ["logs", "tmp"]) mkdirSync(`${HERE}${dir}`, { recursive: true });
writeFileSync(`${HERE}old-index-shutdown.test.ts`, execFileSync("git", ["show", "7fae2485:./src/index-shutdown.test.ts"], { cwd: BACKEND }));

const FALLBACK = "setTimeout(() => process.exit(code), 2_000).unref();";
const START = "await startServer(app, config.PORT);";
const TEST = "index-shutdown.test.ts";
const index = `src/${TEST}`, scan = "src/lock-sites.test.ts";
const BOTH = "[...sqlStatements(code, unescaped), ...sqlStatements(code, (sql) => unescaped(stripSqlComments(sql)))]";
const timing = [
  ['child.kill("SIGTERM");', 'const j3ioStart = performance.now(); child.kill("SIGTERM");'],
  ["return { ...result, postCloseMs", `j3ioMark(${JSON.stringify(`${HERE}timing.txt`)}, JSON.stringify({ fault: process.env.J3IO_NAME, mode, fromSignal: Math.round(performance.now() - j3ioStart), afterClose: Math.round(result.at - Number(closedAt)), heldBack: proxy?.heldBack?.() }) + "\\n"); return { ...result, postCloseMs`],
];
const T = { [TEST]: timing };
const edit = (...edits) => ({ [TEST]: [...timing, ...edits] });
// The silence falls at the moment the first question of the maintenance pass has gone out (F-T-051-563).
const align = (wait) => [
  ["  let heldBack = 0;", "  let heldBack = 0;\n  let armed = false;\n  let reached!: () => void;\n  const tick = new Promise<void>((r) => { reached = r; });"],
  ["near.on(\"data\", (chunk) => forward(far, chunk));", `near.on("data", (chunk) => {
      forward(far, chunk);
      if (armed && chunk.includes("SELECT call_id FROM room_cleanup WHERE retry_at")) { armed = false; j3ioMark(${JSON.stringify(`${HERE}timing.txt`)}, "room_cleanup in flight\\n"); setTimeout(reached, ${wait}); }
    });`],
  ["    heldBack: () => heldBack,", "    heldBack: () => heldBack,\n    align: () => { armed = true; return tick; },"],
  ["await pause(300);", "await pause(300); await Promise.race([proxy.align(), pause(5_000).then(() => { throw new Error('no tick'); })]);"],
];
const NEVER = "await new Promise(() => {});";
// name: [test file, name filter, wanted, edits in the vitest process, edits in the child, whole files]
const cases = {
  none: [index, "", "green", T, null],
  // The old points.
  p541_clock: [index, "falls silent", "green", edit(["const BACKEND_DIR", "Date.now = () => 1798243220313;\nconst BACKEND_DIR"]), null],
  p531_zero: [index, "531:", "red", T, [["\n      exit(1);", "\n      exit(0);"]]],
  p542_five: [index, "falls silent", "red", T, [[FALLBACK, FALLBACK.replace("2_000", "5_000")]]],
  p542_none: [index, "falls silent", "red", T, [[FALLBACK, ""]]],
  p542_slowClose: [index, "healthy", "green", T, [[START, `app.addHook("onClose", async () => { await new Promise((r) => setTimeout(r, 2_100)); });\n  ${START}`]]],
  p550_strippedOnly: [scan, "", "red", { "lock-sites.ts": [[BOTH, "sqlStatements(code, (sql) => unescaped(stripSqlComments(sql)))"]] }, null],
  p551_rawOnly: [scan, "", "red", { "lock-sites.ts": [[BOTH, "sqlStatements(code, unescaped)"]] }, null],
  p561_noSilence: [index, "falls silent", "red", edit(["proxy.silence();", ""]), null],
  p561_oldNoSilence: [index, "falls silent", "green (old test)", { [TEST]: [["proxy.silence();", ""]] }, null, { [TEST]: `${HERE}old-${TEST}` }],
  p562_writeFail: [index, "healthy", "red", edit(["await writeFile(preloadPath, preload);", 'throw new Error("disk is full");']), null],
  p562_half: [index, "healthy", "red", edit(["await writeFile(preloadPath, preload);", 'await writeFile(preloadPath, "half"); throw new Error("disk is full");']), null],
  p563_busy: [index, "falls silent", "green", edit(...align(0)), null],
  p563_busy20: [index, "falls silent", "green", edit(...align(20)), null],
  p563_oldBusy: [index, "falls silent", "red (old test)", { [TEST]: align(0).map(([a, b]) => a.startsWith("  let heldBack") ? ["  let hole = false;", b.replace("let heldBack = 0;", "let hole = false;")]
    : a.startsWith("near.on") ? ['near.on("data", (chunk) => { if (!hole) far.write(chunk); });', b.replace("forward(far, chunk);", "if (!hole) far.write(chunk);")]
      : a.startsWith("    heldBack") ? ["    port: addr.port,", "    port: addr.port,\n    align: () => { armed = true; return tick; },"] : [a, b]) }, null, { [TEST]: `${HERE}old-${TEST}` }],
  // Failing in the middle: which error is told, what stays behind?
  midDies: [index, "healthy", "red", T, [[START, `process.exit(3);\n${START}`]]],
  midNoStart: [index, "healthy", "red", T, [[START, `await new Promise((r) => setTimeout(r, 600_000));\n${START}`]]],
  midProxy: [index, "falls silent", "red", edit(["await pause(300);\n        proxy.silence();", 'throw new Error("in the middle");']), null],
  midNoSpawn: [index, "healthy", "red", edit(["child = spawn(process.execPath,", 'child = spawn("/no/such/program",']), null],
  midNoEnd: [index, "healthy", "red", T, [["void app.close().then(", "void new Promise<void>(() => { setInterval(() => {}, 1_000); }).then("]]],
  unlinkFails: [index, "healthy", "red", edit(["await unlink(preloadPath).catch(", 'await Promise.reject(Object.assign(new Error("no right to unlink"), { code: "EPERM" })).catch(']), null],
  rmdirFails: [index, "healthy", "red", edit(["await rmdir(folder).catch(", 'await Promise.reject(new Error("no right to rmdir")).catch(']), null],
  twoErrors: [index, "healthy", "red", edit(["await writeFile(preloadPath, preload);", 'throw new Error("disk is full");'], ["await rmdir(folder).catch(", 'await Promise.reject(new Error("no right to rmdir")).catch(']), null],
  proxyEndFails: [index, "falls silent", "red", edit(["proxy?.end();", 'if (proxy) throw new Error("proxy end failed");'], ["await pause(300);\n        proxy.silence();", 'throw new Error("in the middle");']), null],
  // Longer than the limit of the test itself.
  hangSetup: [index, "falls silent", "red", edit(["const made = await fetch(", `${NEVER}\n        const made = await fetch(`]), null],
};
const children = () => readdirSync("/proc").filter((p) => /^\d+$/.test(p)).filter((p) => {
  try { return readlinkSync(`/proc/${p}/cwd`) === BACKEND && readFileSync(`/proc/${p}/cmdline`, "utf8").includes("src/index.ts"); } catch { return false; }
});
const folders = () => (existsSync(`${HERE}tmp`) ? readdirSync(`${HERE}tmp`).filter((f) => f.startsWith("yaarian")) : []);
const names = process.argv.slice(2);
for (const name of names.length ? names : Object.keys(cases)) {
  const [test, filter, wanted, files, child, whole] = cases[name];
  const mark = `${HERE}logs/${name}.loaded`;
  writeFileSync(mark, "");
  const before = { folders: folders(), children: children() };
  const env = {
    ...process.env, YAARIAN_TEST_DATABASE: "yaarian_j3io_test", TMPDIR: `${HERE}tmp`, J3IO_NAME: name,
    J3IO_FAULT: JSON.stringify({ name: `vitest:${name}`, files, whole, mark }),
    ...(child ? { J3IO_CHILD: JSON.stringify({ name: `child:${name}`, edits: child, mark }), NODE_OPTIONS: `--import ${HERE}child.mjs` } : {}),
  };
  const started = performance.now();
  const run = spawnSync("npm", ["test", "--", "--config", `${HERE}vitest.config.mjs`, test, ...(filter ? ["-t", filter] : []),
    "--reporter=verbose", "--maxWorkers=1"], { cwd: BACKEND, env, encoding: "utf8", timeout: 170_000 });
  const out = `${run.stdout}${run.stderr}`;
  writeFileSync(`${HERE}logs/${name}.log`, out);
  const loaded = readFileSync(mark, "utf8").trim().split("\n");
  const wantMark = child ? `child:${name}` : `vitest:${name}`;
  const count = /Tests\s+(.*)/.exec(out)?.[1];
  const why = [...out.matchAll(/^(?:\S*\s*)?(?:AssertionError|AggregateError|Error|Caused by).*$/gm)].slice(0, 3).map((m) => m[0].slice(0, 150));
  const left = { processes: children().filter((p) => !before.children.includes(p)), folders: folders().filter((f) => !before.folders.includes(f)) };
  console.log(`${name}: ${run.status === 0 ? "green" : "red"} (want ${wanted}) loaded=${loaded.includes(wantMark)} ${Math.round((performance.now() - started) / 100) / 10}s [${count}] left=${JSON.stringify(left)} ${why.join(" // ")}`);
}
