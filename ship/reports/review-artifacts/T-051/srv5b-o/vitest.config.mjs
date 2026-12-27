// One worker, no module cache. SRV5BP_FAULT, _OLD and _PRINT change files in memory only.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { faults } from "./faults.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const src = here("../../projects/yaarian/services/backend/src/");
const id = process.env.SRV5BP_FAULT;
const old = process.env.SRV5BP_OLD === "1";
const fault = id ? faults[id] : undefined;
if (id && !fault) throw new Error(`no fault ${id}`);
const T = "staff/clean-text.test.ts";
const LIMIT = "    expect((10 * cpu(long, 1)) / tenShort).toBeLessThan(20);";
const OLD_LIMIT = "    expect(performance.now() - started).toBeLessThan(10_000);";

function once(text, [from, to], name) {
  if (text.split(from).length !== 2) throw new Error(`not exactly once in ${name}: ${from}`);
  return text.replace(from, () => to);
}

const plugin = {
  name: "srv5bp", enforce: "pre",
  load(path) {
    const file = path.split("?")[0];
    if (!file.startsWith(src)) return null;
    const name = file.slice(src.length);
    const edits = [...(fault?.edits[name] ?? [])];
    if (name === T && process.env.SRV5BP_PRINT) {
      edits.push(old
        ? [OLD_LIMIT, `    const took = performance.now() - started;\n    console.log("SRV5BP old " + took.toFixed(0) + " ms");\n    expect(took).toBeLessThan(10_000);`]
        : [LIMIT, `    const one = cpu(long, 1);\n    const ratio = (10 * one) / tenShort;\n    console.log("SRV5BP ratio " + ratio.toFixed(2) + " long " + one + " us, ten short " + tenShort + " us, pid " + process.pid + " parent " + process.ppid);\n    expect(ratio).toBeLessThan(20);`]);
    }
    if (!edits.length && !fault?.append?.[name] && !(old && name === T)) return null;
    let text = readFileSync(old && name === T ? here("./old-clean-text.txt") : file, "utf8");
    for (const edit of edits) text = once(text, edit, name);
    text += fault?.append?.[name] ?? "";
    if (fault?.edits[name]) text += `\nconsole.log("SRV5BP-FAULT ${id} loaded in ${name}");\n`;
    return text;
  },
};

export default {
  root: here("../../"),
  plugins: [plugin],
  test: {
    include: ["projects/yaarian/services/backend/src/{j5a-together,staff/clean-text}.test.ts"],
    testTimeout: Number(process.env.SRV5BP_TIMEOUT ?? 15_000),
    hookTimeout: 15_000,
    maxWorkers: 1,
    fileParallelism: false,
    fsModuleCache: false,
  },
};
