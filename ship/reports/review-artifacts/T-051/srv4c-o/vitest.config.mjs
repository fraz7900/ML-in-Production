// One planted fault per run, put in while the module loads: no tracked file is written.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("./", import.meta.url));
const id = process.env.SRV4C_FAULT;
const fault = id ? JSON.parse(readFileSync(`${here}faults.json`, "utf8"))[id] : undefined;
if (id && !fault) throw new Error(`no such fault: ${id}`);

const plant = {
  name: "srv4c-plant",
  enforce: "pre",
  transform(code, file) {
    const edits = Object.entries(fault ?? {}).filter(([name]) => file.split("?")[0].endsWith(`/backend/src/${name}`));
    if (!edits.length) return undefined;
    let text = code;
    for (const [from, to] of edits[0][1]) {
      if (text.split(from).length !== 2) throw new Error(`${id}: place not found once: ${from}`);
      text = text.replace(from, () => to);
    }
    return { code: `${text}\nprocess.stdout.write("SRV4C-FAULT ${id} loaded in ${edits[0][0]}\\n");\n`, map: null };
  },
};

export default {
  root: fileURLToPath(new URL("../../", import.meta.url)),
  plugins: [plant],
  test: {
    include: ["projects/yaarian/services/backend/src/j5a-together.test.ts"],
    testTimeout: 15_000,
    hookTimeout: 15_000,
    maxWorkers: 1,
    fileParallelism: false,
    fsModuleCache: false,
  },
};
