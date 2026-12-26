// For files a test or script reads as text (README, config.ts as a source, tsconfig.build.json): a fault is put into what is read.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { FAULTS } from "./faults.mjs";

const name = process.env.FAULT ?? "none";
const reads = FAULTS[name]?.reads ?? [];
if (reads.length > 0) {
  const real = fs.readFileSync;
  fs.readFileSync = function (path, ...rest) {
    const got = real.call(this, path, ...rest);
    let text = got;
    for (const [target, from, to] of reads) {
      if (typeof text !== "string" || !String(path).endsWith(target)) continue;
      if (text.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${target}`);
      text = text.replace(from, () => to);
      process.stderr.write(`APPLIED ${name} read of ${target}\n`);
    }
    return text;
  };
  syncBuiltinESMExports();
}
