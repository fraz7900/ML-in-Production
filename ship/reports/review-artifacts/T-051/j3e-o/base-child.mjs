// Loads the three product files of d4c1ef37 into the real program, and says so on stderr (index.ts swallows console.log).
import { execFileSync } from "node:child_process";
import { writeSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
registerHooks({ load(url, context, next) {
  const name = url.match(/projects\/yaarian\/services\/backend\/src\/(app|delivery|auth\/revocations)\.ts(?:\?.*)?$/);
  if (!name) return next(url, context);
  const path = name[0].split("?")[0];
  writeSync(2, `BASE ${path}\n`);
  const ts = execFileSync("git", ["show", `d4c1ef37:${path}`], { encoding: "utf8" });
  return { format: "module", source: stripTypeScriptTypes(ts, { mode: "transform" }), shortCircuit: true };
} });
