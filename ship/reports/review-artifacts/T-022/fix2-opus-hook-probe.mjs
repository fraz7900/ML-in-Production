// T-022 fix-pass-2 Opus check: does any configured pnpmfile get loaded by the guard (or by plain pnpm) before rejection?
// Usage (from projects/yaarian): PROBE_SCRATCH=<absolute dir outside projects/yaarian> node <this file>
// For each case: copy the project (no node_modules), apply the mutation, run the guard, record exit code and whether the
// hook's marker file was written. Then, separately, run `pnpm config list --json` in a fresh copy to see if pnpm itself
// honours the setting (so a guard miss is a real bypass, not a spelling pnpm ignores).
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = process.cwd();
const parent = process.env.PROBE_SCRATCH;
if (!parent) throw new Error("set PROBE_SCRATCH");
mkdirSync(parent, { recursive: true });
const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);
const HOOK = "require('fs').writeFileSync(require('path').join(__dirname, 'HOOK_RAN'), 'loaded');\nmodule.exports = { hooks: {} };\n";
const HOOK_MJS = "import { writeFileSync } from 'node:fs';\nwriteFileSync(new URL('./HOOK_RAN', import.meta.url), 'loaded');\nexport const hooks = {};\n";

const ws = (text) => (dir) => appendFileSync(join(dir, "pnpm-workspace.yaml"), `\n${text}\n`);
const CASES = [
  ["control-plain", ws("pnpmfile: ./evil.cjs"), {}],
  ["alias-key", ws("x-k: &k pnpmfile\n*k : ./evil.cjs"), {}],
  ["hex-escape", ws('"pnpm\\x66ile": ./evil.cjs'), {}],
  ["unicode-escape", ws('"pnpmfil\\u0065": ./evil.cjs'), {}],
  ["quoted-line-fold", ws('"pnpm\\\n  file": ./evil.cjs'), {}],
  ["explicit-key", ws("? pnpmfile\n: ./evil.cjs"), {}],
  ["kebab-global", ws("global-pnpmfile: ./evil.cjs"), {}],
  ["camel-pnpmFile", ws("pnpmFile: ./evil.cjs"), {}],
  ["tag-key", ws("!!str pnpmfile: ./evil.cjs"), {}],
  ["npmrc-pnpmfile", (d) => appendFileSync(join(d, ".npmrc"), "\npnpmfile=./evil.cjs\n"), {}],
  ["npmrc-globalPnpmfile", (d) => appendFileSync(join(d, ".npmrc"), "\nglobalPnpmfile=./evil.cjs\n"), {}],
  ["package-json-pnpm-field", (d) => {
    const pkg = JSON.parse(readFileSync(join(d, "package.json"), "utf8"));
    writeFileSync(join(d, "package.json"), JSON.stringify({ ...pkg, pnpm: { pnpmfile: "./evil.cjs" } }, null, 2));
  }, {}],
  ["default-pnpmfile-cjs", (d) => writeFileSync(join(d, ".pnpmfile.cjs"), HOOK), {}],
  ["default-pnpmfile-mjs", (d) => writeFileSync(join(d, ".pnpmfile.mjs"), HOOK_MJS), {}],
  ["env-pnpm_config_pnpmfile", () => {}, { pnpm_config_pnpmfile: "./evil.cjs" }],
  ["env-PNPM_CONFIG_PNPMFILE", () => {}, { PNPM_CONFIG_PNPMFILE: "./evil.cjs" }],
  ["env-pnpm_config_global_pnpmfile", () => {}, { pnpm_config_global_pnpmfile: "./evil.cjs" }],
  ["env-npm_config_pnpmfile", () => {}, { npm_config_pnpmfile: "./evil.cjs" }],
];

function copy(label, mutate) {
  const dir = mkdtempSync(join(parent, `${label}-`));
  cpSync(root, dir, { recursive: true, filter: (p) => !SKIPPED.has(p.split("/").pop()) });
  writeFileSync(join(dir, "evil.cjs"), HOOK);
  mutate(dir);
  return dir;
}

const redact = (text) => text.split(parent).join("<SCRATCH>").split(homedir()).join("<HOME>");
const rows = [];
for (const [label, mutate, env] of CASES) {
  const g = copy(`${label}-guard`, mutate);
  const guard = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: g, encoding: "utf8", env: { ...process.env, ...env } });
  const p = copy(`${label}-pnpm`, mutate);
  spawnSync("pnpm", ["config", "list", "--json"], { cwd: p, encoding: "utf8", env: { ...process.env, ...env } });
  rows.push({
    case: label,
    guardExit: guard.status,
    hookLoadedByGuard: existsSync(join(g, "HOOK_RAN")),
    pnpmHonoursIt: existsSync(join(p, "HOOK_RAN")),
    guardStderr: redact(guard.stderr.trim()).split("\n").slice(0, 3).join(" | "),
  });
}
for (const row of rows) console.log(JSON.stringify(row));
