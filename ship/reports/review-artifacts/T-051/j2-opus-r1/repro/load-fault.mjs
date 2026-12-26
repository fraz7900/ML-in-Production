// A load hook for plain node with tsx: the fault is put into the source before tsx sees it, by way of the file read.
import fs from "node:fs";
import { registerHooks, syncBuiltinESMExports } from "node:module";
const FAULTS = {
  "build-has-one-more": ["services/backend/tsconfig.build.json", "\"src/index.ts\"", "\"src/index.ts\", \"src/staff/decide.ts\""],
  "build-misses-one": ["services/backend/tsconfig.build.json", "\"src/index.ts\"", ""],
  "missing-never-found": ["scripts/check-image.ts", ".filter((file) => !paths.includes(file));", ".filter(() => false);"],
  "unknown-commit-passes": ["scripts/check-image.ts", "(allowUnknown && label === \"unknown\")", "label === \"unknown\""],
  "label-only": ["scripts/check-image.ts", "if (label !== told) return", "if (false) return"],
  "index-no-stop": ["services/backend/src/index.ts", "if (config.friendCallsSettingMissing) throw", "if (false) throw"],
};
const fault = FAULTS[process.env.FAULT];
if (fault) {
  const [target, from, to] = fault;
  const plant = (text) => {
    if (text.split(from).length !== 2) throw new Error(`does not fit ${target}`);
    process.stderr.write(`APPLIED ${process.env.FAULT} ${target}\n`);
    return text.replace(from, () => to);
  };
  const real = fs.readFileSync;
  fs.readFileSync = function (path, ...rest) {
    const got = real.call(this, path, ...rest);
    return target.endsWith(".json") && typeof got === "string" && String(path).endsWith(target) ? plant(got) : got;
  };
  syncBuiltinESMExports();
  if (target.endsWith(".ts")) registerHooks({ load(url, context, next) {
    if (!url.split("?")[0].endsWith(target)) return next(url, context);
    const { stripTypeScriptTypes } = process.getBuiltinModule("node:module");
    const text = plant(real(new URL(url.split("?")[0]), "utf8"));
    return { format: "module", shortCircuit: true, source: stripTypeScriptTypes(text, { mode: "transform" }) };
  } });
}
