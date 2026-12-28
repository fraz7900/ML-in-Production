// Changes the sources while vitest loads them; no tracked file changes.
// FAULT=<name> plants a fault in call-step.ts (OLD = the source of d86c7b89), MINE=1 adds the tests of mine.txt.
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const LATE = "AND (NOT (${over}) OR NOT (${roomWork.join(\" OR \")})))`;";
const OVER = "const over = \"c.state IN ('ended', 'expired', 'declined', 'cancelled')\";";

const FAULTS = {
  OLD: ["the source of the round before", null, null],
  parens: ["the brackets around the OR are lost: any free call of anybody counts for every pair", LATE,
    "AND NOT (${over}) OR NOT (${roomWork.join(\" OR \")}))`;"],
  pair: ["asked of the pair: one finished held call excuses the pair's live one", LATE,
    LATE.replace(/\)`;$/, ") AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.friendship_id = ${friendship}.id AND ${over} AND (${roomWork.join(\" OR \")}))`;")],
  acceptedIsOver: ["`accepted` counts as over, for the step too", "'declined', 'cancelled')\"", "'declined', 'cancelled', 'accepted')\""],
  byTime: ["over is read from accepted_at, not from the state", "NOT (${over}) OR", "c.accepted_at IS NOT NULL OR"],
  onlyCleanup: ["a live call is late only while room_cleanup holds it", "NOT (${over}) OR", "(NOT (${over}) AND ${roomWork[0]}) OR"],
  liveOnly: ["only a live call is late, a finished free one is not", LATE, "AND NOT (${over}))`;"],
  stepLive: ["the step deletes live calls: `ready` loses the state", "const ready = `${over}", "const ready = `true"],
  liveNames: ["the late question names the two live states: a later state would be excused", "NOT (${over}) OR", "c.state IN ('ringing', 'accepted') OR"],
  oldWork: ["the live call is late only until the room word stands", "NOT (${over}) OR",
    "(NOT (${over}) AND NOT EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id AND created_at <= now() - interval '1 hour')) OR"],
};

export default {
  test: { testTimeout: 60_000, hookTimeout: 60_000 },
  plugins: [{
    name: "opus-review", enforce: "pre",
    transform(code, id) {
      if (id.endsWith("/erase/loop-all.test.ts") && process.env.MINE) {
        // MINE names the files: mine, cost, or live (the reviewer's own case of round 1, copied unchanged).
        return `import { allTroubles } from "./all-queues.js";\nimport { consentEraseList } from "./consent-step.js";\n${code.slice(0, code.lastIndexOf("});"))}${
          process.env.MINE.split(",").map((name) => read(`./${name}.txt`)).join("\n")}\n});`;
      }
      if (!id.endsWith("/erase/call-step.ts") || !process.env.FAULT) return undefined;
      const [what, from, to] = FAULTS[process.env.FAULT];
      const mark = `\nconsole.log("PLANTED ${process.env.FAULT}");`;
      if (!from) return read("./old-call-step.txt") + mark;
      if (code.split(from).length !== 2) throw new Error(`${what}: the text is there ${code.split(from).length - 1} times`);
      return code.replace(from, () => to) + mark;
    },
  }],
};
