// Puts the round 1 head's command beside the built one as dist/staff/waiting-r1.js (dist is git-ignored). Everything it
// imports is the same at both heads.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend";
const ts = createRequire(`${BACKEND}/package.json`)("typescript");
const source = execFileSync("git", ["show", "e024fd074995191d11d28ede23cf8bb7515c8a8f:projects/yaarian/services/backend/src/staff/waiting.ts"],
  { cwd: BACKEND, encoding: "utf8" });
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } });
writeFileSync(`${BACKEND}/dist/staff/waiting-r1.js`, outputText);
console.log("written");
