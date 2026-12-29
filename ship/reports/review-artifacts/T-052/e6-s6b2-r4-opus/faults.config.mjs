// One vitest project per pause or fault of mine; the source is changed while loading and each prints LOADED <name>.
import { readFileSync } from "node:fs";

const TEST = "src/safety/erase/report.test.ts", REPORT = "src/safety/erase/report.ts";
const projects = [];
const edit = (code, pairs, name) => pairs.reduce((text, [find, put]) => {
  if (text.split(find).length !== 2) throw new Error(`${name}: not exactly once: ${find}`);
  return text.replace(find, () => put);
}, code);
function only(focus) {
  const text = readFileSync(TEST, "utf8"), found = text.indexOf(focus), at = text.lastIndexOf("\n  it", found);
  if (found < 0 || at < 0) throw new Error("focus " + focus);
  return text.slice(0, at + 5) + ".only" + text.slice(at + 5);
}
function project(name, focus, pairs, testPairs) {
  const mark = `\nconsole.log("LOADED ${name}");\n`;
  const testCode = edit(only(focus), testPairs, name) + (pairs.length ? "" : mark);
  const code = pairs.length ? edit(readFileSync(REPORT, "utf8"), pairs, name) + mark : undefined;
  projects.push({
    test: { name, include: [TEST], allowOnly: true, testTimeout: 60_000, hookTimeout: 30_000 },
    plugins: [{ name, enforce: "pre", transform(_, id) {
      if (id.endsWith("/" + TEST)) return testCode;
      if (code && id.endsWith("/" + REPORT)) return code;
    } }],
  });
}

const CHECK = "judges every count of one report", DRY = "counts all of dry-run at one time";
const SET = "      await set(hour);", LOCK = '\n        await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");';
const START = "        running = start();";
const wait = (when = "ahead === 2", ms = "2_300") => `if (${when}) await new Promise((r) => setTimeout(r, ${ms}));`;
const LATE_START = [[START, `${wait()}\n${START}`]], LATE_LOOK = [[START, `${START}\n${wait()}`]];

// A. Pauses without a fault: all have to be green, but for the last, which has to end in the helper's own words.
for (const [test, focus] of [["check", CHECK], ["dry", DRY]]) {
  project(`${test}-pause-before-seeding`, focus, [], [[SET, `${wait()}\n${SET}`]]);
  project(`${test}-pause-after-seeding`, focus, [], [[SET, `${SET}\n${wait()}`]]);
  project(`${test}-pause-before-lock`, focus, [], [[LOCK, `\n${wait()}${LOCK}`]]);
  project(`${test}-pause-before-start`, focus, [], LATE_START);
  project(`${test}-pause-before-look`, focus, [], LATE_LOOK);
}
project("three-late-starts", DRY, [], [[START, `${wait("true", "ahead * 1_000 + 300")}\n${START}`]]);

// B. Faults: red is wanted, unless the name says gap.
const byClock = (expression) => `${expression}.replaceAll("statement_timestamp()", "clock_timestamp()")`;
const DRY_CALLS = [['calls: numberSql("calls c", `c.id IN (${going})`)', `calls: ${byClock('numberSql("calls c", `c.id IN (${going})`)')}`]];
project("fault-2071-calls-by-clock-late-look", DRY, DRY_CALLS, LATE_LOOK);
project("fault-calls-by-clock-late-start", DRY, DRY_CALLS, LATE_START);
project("fault-check-requests-by-clock", CHECK, [['late: lateRequestSql("r"),', `late: ${byClock('lateRequestSql("r")')},`]], []);
project("fault-check-consents-by-clock", CHECK, [['late: latePairSql("f", consentEraseWorkSql("f"), ERASE_LATE_HOURS),',
  `late: ${byClock('latePairSql("f", consentEraseWorkSql("f"), ERASE_LATE_HOURS)')},`]], []);
project("fault-check-all-by-clock", CHECK, [["[`${kind}_late`, countSql(from, late, at)]", `[\`\${kind}_late\`, ${byClock("countSql(from, late, at)")}]`]], []);
// The calls of check in a second statement of their own, which begins only when the first has got its lock.
project("fault-check-calls-in-second-statement", CHECK, [['  const chats = kindCounts(row, "chats");\n  const requests',
  '  Object.assign(row, await oneStatement(db, { calls_due: KIND_COLUMNS.calls_due, calls_late: KIND_COLUMNS.calls_late }));\n' +
  '  const chats = kindCounts(row, "chats");\n  const requests']], []);
// Kinds of dry-run that the test does not compare.
project("gap-dry-requests-by-clock", DRY, [['requests: numberSql("friend_requests r", dueForRequestEraseSql("r", COUNTED_TO))',
  `requests: ${byClock('numberSql("friend_requests r", dueForRequestEraseSql("r", COUNTED_TO))')}`]], []);

const wanted = process.env.ONLY?.split(",");
export default { test: { projects: projects.filter((p) => !wanted || wanted.includes(p.test.name)) } };
