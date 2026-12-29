// Scratch: plants ONE fault (env FAULT) in a module as it is loaded. No file under src/ is touched.
// A fault is one file and one or more pairs [find, replace]; every find must stand in the file exactly once.
import { defineConfig } from "vitest/config";

const REPORT = "/src/safety/erase/report.ts";
const TEST = "/src/safety/erase/report.test.ts";

const FAULTS = {
  "requests-capped-at-500": [REPORT, ['requests: numberSql("friend_requests r", dueForRequestEraseSql("r", COUNTED_TO)),',
    'requests: `(SELECT count(*)::int FROM (SELECT 1 FROM friend_requests r WHERE ${dueForRequestEraseSql("r", COUNTED_TO)} LIMIT 500) x)`,']],
  "1923-consent-count-at-own-time": [REPORT, ['const consentPairs = duePairSql("f", consentEraseWorkSql("f"), COUNTED_TO);',
    'const consentPairs = duePairSql("f", consentEraseWorkSql("f"), COUNTED_TO).replaceAll("statement_timestamp()", "clock_timestamp()");']],
  "1924-late-chats-at-own-time": [REPORT, ['late: lateChatSql("f", ERASE_LATE_HOURS),',
    'late: lateChatSql("f", ERASE_LATE_HOURS).replaceAll("statement_timestamp()", "clock_timestamp()"),']],
  "1924-late-requests-at-own-time": [REPORT, ['late: lateRequestSql("r"),',
    'late: lateRequestSql("r").replaceAll("statement_timestamp()", "clock_timestamp()"),']],
  // Not a fault of the product: the report starts 2.3 s late every time. The test has to stay green.
  "slow-start": [TEST, ["        running = start();", "        await new Promise((r) => setTimeout(r, 2_300));\n        running = start();"]],
  "check-only-39-hours": [REPORT, ['due: `f.chat_erased_at IS NULL AND ${dueForChatEraseSql("f")}`',
    'due: `f.chat_erased_at IS NULL AND ${dueForChatEraseSql("f").replace("48 hours", "39 hours")}`']],
};

const name = process.env.FAULT;
if (!FAULTS[name]) throw new Error(`no such fault: ${name}`);
const [file, ...pairs] = FAULTS[name];

export default defineConfig({
  plugins: [{
    name: "planted-fault",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(file)) return null;
      const planted = pairs.reduce((text, [find, replace]) => {
        if (text.split(find).length !== 2) throw new Error(`FAULT ${name}: target text not there exactly once`);
        return text.replace(find, () => replace);
      }, code);
      process.stdout.write(`FAULT LOADED ${name}\n`);
      return planted;
    },
  }],
  test: { testTimeout: 60_000, hookTimeout: 30_000 },
});
