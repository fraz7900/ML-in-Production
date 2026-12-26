// Loaded by NODE_OPTIONS. Acts only in the child that runs src/index.ts: the test's preload reads index.ts with readFileSync,
// so the fault is put in there.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

if (process.argv[1]?.endsWith("/src/index.ts") && process.env.J3IO_CHILD) {
  const { name, edits, mark } = JSON.parse(process.env.J3IO_CHILD);
  const read = fs.readFileSync;
  fs.readFileSync = (path, ...rest) => {
    let text = read(path, ...rest);
    if (typeof text !== "string" || !String(path).endsWith("/src/index.ts")) return text;
    for (const [from, to] of edits) {
      if (text.split(from).length !== 2) throw new Error("child fault target missing");
      text = text.replace(from, () => to);
    }
    fs.appendFileSync(mark, `${name}\n`);
    return text;
  };
  syncBuiltinESMExports();
}
