// One planted fault per run, put in while the module loads: no tracked file is written. SRV5O_FAULT names it.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { faults, observer } from "./faults.mjs";

const id = process.env.SRV5O_FAULT;
const fault = id ? faults[id] : undefined;
if (id && !fault) throw new Error(`no such fault: ${id}`);
const old = process.env.SRV5O_OLD === "1"; // the test file as it was at the base
const J = "j5a-together.test.ts";
const loaded = [];

const plant = {
  name: "srv5o-plant",
  enforce: "pre",
  transform(code, file) {
    const name = Object.keys({ ...fault?.edits, [J]: 1 }).find((key) => file.split("?")[0].endsWith(`/backend/src/${key}`));
    if (!name) return undefined;
    let text = name === J && old ? readFileSync(new URL("./old-j5a.txt", import.meta.url), "utf8") : code;
    for (const [from, to] of fault?.edits?.[name] ?? []) {
      if (text.split(from).length !== 2) throw new Error(`${id}: place not found once in ${name}: ${from}`);
      text = text.replace(from, () => to);
      loaded.push(name);
    }
    if (name === J && fault?.observe) text += observer;
    const says = fault?.edits?.[name] ? `\nprocess.stdout.write("SRV5O-FAULT ${id} loaded in ${name}\\n");\n` : "";
    return { code: text + says, map: null };
  },
};

export default {
  root: fileURLToPath(new URL("../../", import.meta.url)),
  plugins: [plant],
  test: {
    include: ["projects/yaarian/services/backend/src/{j5a-together,app,lock-sites*,pr1*scan*,pr162*}.test.ts"],
    testTimeout: 15_000,
    hookTimeout: 15_000,
    maxWorkers: 1,
    fileParallelism: false,
    fsModuleCache: false,
  },
};
