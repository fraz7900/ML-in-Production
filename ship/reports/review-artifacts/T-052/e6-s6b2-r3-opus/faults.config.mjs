// One vitest project per fault of mine; the source is changed while loading and each prints FAULT LOADED.
import { readFileSync } from "node:fs";

const projects = [];
const edit = (code, pairs, name) => pairs.reduce((text, [find, put]) => {
  if (text.split(find).length !== 2) throw new Error(`${name}: not exactly once: ${find}`);
  return text.replace(find, () => put);
}, code);
function only(file, focus) {
  const text = readFileSync(file, "utf8"), found = text.indexOf(focus), at = text.lastIndexOf("\n  it", found);
  if (found < 0 || at < 0) throw new Error("focus " + focus);
  return text.slice(0, at + 5) + ".only" + text.slice(at + 5);
}
function fault(name, test, focus, source, pairs, testPairs = []) {
  const file = `src/safety/erase/${test}.test.ts`;
  const testCode = edit(only(file, focus), testPairs, name);
  const code = pairs.length ? edit(readFileSync(source, "utf8"), pairs, name) + `\nconsole.log("FAULT LOADED ${name}");\n` : undefined;
  projects.push({
    test: { name, include: [file], allowOnly: true, testTimeout: 60_000, hookTimeout: 30_000 },
    plugins: [{ name, enforce: "pre", transform(_, id) {
      if (id.endsWith("/" + file)) return testCode;
      if (code && id.endsWith("/" + source)) return code;
    } }],
  });
}

const REPORT = "src/safety/erase/report.ts", LOOP = "src/safety/erase/loop.ts", STEP = "src/safety/erase/request-step.ts";
const START = "        running = start();";

// The place the line is counted to moves with the clock while the preview waits.
fault("line-by-moving-clock", "report", "counts all of dry-run at one time", REPORT,
  [["(SELECT GREATEST(line, statement_timestamp() - interval '48 hours')", "(SELECT GREATEST(line, clock_timestamp() - interval '48 hours')"]]);
// A real fault together with a late first start: the second try must still see it.
fault("late-start-hides-nothing", "report", "judges every count of one report", REPORT,
  [['late: lateChatSql("f", ERASE_LATE_HOURS)', 'late: lateChatSql("f", ERASE_LATE_HOURS).replaceAll("statement_timestamp()", "clock_timestamp()")']],
  [[START, `        if (ahead === 2) await new Promise((r) => setTimeout(r, 2_300));\n${START}`]]);
// The same late first start without a fault: green.
fault("late-start-alone", "report", "judges every count of one report", REPORT, [],
  [[START, `        if (ahead === 2) { console.log("FAULT LOADED late-start-alone"); await new Promise((r) => setTimeout(r, 2_300)); }\n${START}`]]);
// Never early: it must end in its own words, not in a green test.
fault("never-early", "report", "counts all of dry-run at one time", REPORT, [],
  [[START, `        console.log("FAULT LOADED never-early"); await new Promise((r) => setTimeout(r, ahead * 1_000 + 300));\n${START}`]]);
// A turn without its limit of 500, and the limit alone (pauses that cost no time).
const NO_PAUSE = [["now: () => clock, pause: async (ms) => { clock += ms; }", "now: () => clock, pause: async () => {}"]];
fault("no-cap-in-a-turn", "report", "counts in dry-run all that is due, though", LOOP,
  [["const CANDIDATE_LIMIT = 500;", "const CANDIDATE_LIMIT = 5_000;"]]);
fault("no-cap-and-no-pauses", "report", "counts in dry-run all that is due, though", LOOP,
  [["const CANDIDATE_LIMIT = 500;", "const CANDIDATE_LIMIT = 5_000;"]], NO_PAUSE);
fault("one-request-never-goes", "report", "counts in dry-run all that is due, though", STEP,
  [['if (!row) return "nothing_due";', 'if (!row || row.id === "many_7") return "nothing_due";']]);
fault("check-late-at-39", "f6d", "750: check", REPORT, [['late: lateChatSql("f", ERASE_LATE_HOURS)', 'late: lateChatSql("f", 39)']]);

// Faults inside the started server.
function child(name, focus, file, find, put) {
  const hook = `import { registerHooks } from "node:module"; import { writeSync } from "node:fs";
    registerHooks({ load(url, c, next) { const got = next(url, c); if (!url.endsWith(${JSON.stringify(file)})) return got;
      const code = String(got.source), bad = code.replace(new RegExp(${JSON.stringify(find)}), () => ${JSON.stringify(put)});
      if (bad === code) { writeSync(2, "FAULT TARGET MISSING\\n"); process.exit(9); }
      writeSync(2, "FAULT LOADED ${name}\\n"); return { ...got, source: bad }; } });`;
  const loader = `data:text/javascript;base64,${Buffer.from(hook).toString("base64")}`;
  fault(name, "app-wiring", focus, "", [], [
    ['"src/index.ts"], {', `"--import", "${loader}", "src/index.ts"], {`],
    ['child.stderr.on("data", (chunk) => { out += String(chunk); });',
      'child.stderr.on("data", (chunk) => { out += String(chunk); console.log(String(chunk)); });'],
  ]);
}
const ALL = "the real server starts with ERASING=all", OFF = "the real server with ERASING=off";
child("off-loop-goes-on", OFF, "/src/safety/erase/loop.ts", 'options\\.mode\\s*===\\s*"off"\\s*\\|\\|\\s*stopped', "stopped");
child("kept-not-asked", OFF, "/src/safety/routes.ts", "NOT preserved AND retain_until", "retain_until");
child("all-made-chats-in-app", ALL, "/src/app.ts", "mode:\\s*config\\.ERASING", 'mode: config.ERASING === "all" ? "chats" : config.ERASING');
child("all-has-only-chats", ALL, "/src/safety/erase/loop.ts", 'options\\.mode\\s*!==\\s*"all"\\s*\\?\\s*\\[chats\\]', "true ? [chats]");

const wanted = process.env.ONLY?.split(",");
export default { test: { projects: projects.filter((p) => !wanted || wanted.includes(p.test.name)) } };
