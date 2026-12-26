// One fault at a time. From services/backend: node ../../../../data/j3h-O/run.mjs [name...]
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const BACKEND = process.cwd();
const FALLBACK = "setTimeout(() => process.exit(code), 2_000).unref();";
const START = "await startServer(app, config.PORT);";
const index = "src/index-shutdown.test.ts", stop = "src/stop-shutdown.test.ts", upgrade = "src/upgrade.test.ts";
// Writes the two times of each child run to timing.txt.
const timing = [
  ['child.kill("SIGTERM");', 'const j3hoStart = performance.now(); child.kill("SIGTERM");'],
  ["return { ...result, postCloseMs", `j3hoMark(${JSON.stringify(`${HERE}timing.txt`)}, JSON.stringify({ fault: process.env.J3HO_NAME, mode, fromSignal: Math.round(performance.now() - j3hoStart), afterClose: Math.round(result.at - Number(closedAt)) }) + "\\n"); return { ...result, postCloseMs`],
];
const T = { "index-shutdown.test.ts": timing };
// name: [test file, name filter, wanted, edits in the vitest process, edits in the child]
const cases = {
  none: [index, "", "green", T, null],
  // The old points.
  p541_clock: [index, "falls silent", "green", { "index-shutdown.test.ts": [...timing, ["const BACKEND_DIR", "Date.now = () => 1798243220313;\nconst BACKEND_DIR"]] }, null],
  p531_zero: [index, "531:", "red", T, [["\n      exit(1);", "\n      exit(0);"]]],
  p502_late: [stop, "463:", "green", { "auth/revocations.ts": "LATE" }, null],
  p501_twice: [stop, "463:", "red", { "auth/revocations.ts": [["LISTEN ${this.also.channel}", "LISTEN yaarian_session_revocation"]] }, null],
  p471_kept: [upgrade, "471:", "red", { "app.ts": [['socket.once("close", () => upgraded.delete(socket));', ""]] }, null],
  p500_never: [stop, "481/451", "red", { "stop-shutdown.test.ts": [['"x".repeat(4 * 1024 * 1024)', "new Promise(() => {})"]] }, null],
  p542_five: [index, "falls silent", "red", T, [[FALLBACK, FALLBACK.replace("2_000", "5_000")]]],
  p542_none: [index, "falls silent", "red", T, [[FALLBACK, ""]]],
  p542_slowClose: [index, "healthy", "green", T, [[START, `app.addHook("onClose", async () => { await new Promise((r) => setTimeout(r, 2_100)); });\n  ${START}`]]],
  p530_e25: ["src/lock-sites.test.ts", "530:", "red", { "lock-sites.ts": [["sqlStatements(code, (sql) => unescaped(stripSqlComments(sql)))", "sqlStatements(code, unescaped).map((s) => ({ ...s, text: stripSqlComments(s.text) }))"]] }, null],
  // My own.
  notUnref: [index, "healthy", "red", T, [[FALLBACK, FALLBACK.replace(".unref()", "")]]],
  atOnce: [index, "falls silent", "red", T, [[FALLBACK, "process.exit(code);"]]],
  noWord: [index, "531:", "red", T, [[`void app.close().then(() => exit(0), () => {\n      stderr('{"error":"runtime_failed"}\\n');`, "void app.close().then(() => exit(0), () => {"]]],
  noCode: [index, "531:", "red", T, [["process.exitCode = code;", ""]]],
  noCutUpgraded: [stop, "481/451", "red", { "app.ts": [["for (const socket of upgraded) socket.destroy();", ""]] }, null],
  smallAnswer: [stop, "481/451", "red", { "stop-shutdown.test.ts": [['"x".repeat(4 * 1024 * 1024)', '"x"']] }, null],
  noCutTimer: [upgrade, "471:", "red", { "app.ts": [["app.server.closeAllConnections();\n      for (const socket of upgraded) socket.destroy();", ""]] }, null],
  commentsKept: ["src/lock-sites.test.ts", "", "red", { "lock-sites.ts": [["unescaped(stripSqlComments(sql))", "unescaped(sql)"]] }, null],
  // Failing in the middle: what stays behind?
  midNoStart: [index, "healthy", "red", T, [[START, `await new Promise((r) => setTimeout(r, 600_000));\n${START}`]]],
  midDies: [index, "healthy", "red", T, [[START, `process.exit(3);\n${START}`]]],
  midNoFile: [index, "healthy", "red", { "index-shutdown.test.ts": [...timing, ["await writeFile(preloadPath, preload);", 'throw new Error("disk is full");']] }, null],
  midNoProxy: [index, "falls silent", "red", { "index-shutdown.test.ts": [...timing, ["await pause(300);\n        proxy.silence();", 'throw new Error("in the middle");']] }, null],
  // The wall clock moves by one second between the start of the test process and of the child.
  clockForward: [index, "", "?", T, [["// Install the final process output guard before loading any dependencies.", "{ const o = performance.timeOrigin; Object.defineProperty(performance, 'timeOrigin', { get: () => o + 1_000 }); }"]]],
  // A machine that stands still for 0.9 s just before the check of the unread answer.
  stall: [stop, "481/451", "?", { "stop-shutdown.test.ts": [["await pause(1_500);", "setTimeout(() => { const t = performance.now(); while (performance.now() - t < 900); }, 1_300); await pause(1_500);"]] }, null],
};
const children = () => readdirSync("/proc").filter((p) => /^\d+$/.test(p)).filter((p) => {
  try { return readlinkSync(`/proc/${p}/cwd`) === BACKEND && readFileSync(`/proc/${p}/cmdline`, "utf8").includes("src/index.ts"); } catch { return false; }
});
const names = process.argv.slice(2);
for (const name of names.length ? names : Object.keys(cases)) {
  const [test, filter, wanted, files, child] = cases[name];
  if (files["auth/revocations.ts"] === "LATE") {
    files["delivery.ts"] = [["await revocations.listen();", "await new Promise((r) => setTimeout(r, 5_100)); await revocations.listen();"]];
    delete files["auth/revocations.ts"];
  }
  const mark = `${HERE}logs/${name}.loaded`;
  writeFileSync(mark, "");
  const env = {
    ...process.env, YAARIAN_TEST_DATABASE: "yaarian_j3ho_test", TMPDIR: `${HERE}tmp`, J3HO_NAME: name,
    J3HO_FAULT: JSON.stringify({ name: `vitest:${name}`, files, mark }),
    ...(child ? { J3HO_CHILD: JSON.stringify({ name: `child:${name}`, edits: child, mark }), NODE_OPTIONS: `--import ${HERE}child.mjs` } : {}),
  };
  const started = performance.now();
  const run = spawnSync("npm", ["test", "--", "--config", `${HERE}vitest.config.mjs`, test, ...(filter ? ["-t", filter] : []),
    "--reporter=verbose", "--maxWorkers=1"], { cwd: BACKEND, env, encoding: "utf8", timeout: 170_000 });
  const out = `${run.stdout}${run.stderr}`;
  writeFileSync(`${HERE}logs/${name}.log`, out);
  const colour = run.status === 0 ? "green" : "red";
  const loaded = readFileSync(mark, "utf8").trim().split("\n");
  const wantMark = child ? `child:${name}` : `vitest:${name}`;
  const count = /Tests\s+(.*)/.exec(out)?.[1];
  const why = [...out.matchAll(/^(?:\S*\s*)?(?:AssertionError|Error|Caused by).*$/gm)].slice(0, 2).map((m) => m[0].slice(0, 170));
  const left = { processes: children().length, folders: existsSync(`${HERE}tmp`) ? readdirSync(`${HERE}tmp`).filter((f) => f.startsWith("yaarian")) : [] };
  console.log(`${name}: ${colour} (want ${wanted}) loaded=${loaded.includes(wantMark)} ${Math.round((performance.now() - started) / 100) / 10}s [${count}] left=${JSON.stringify(left)} ${why.join(" // ")}`);
}
