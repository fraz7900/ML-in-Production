// T-022 fix-pass-2 Opus check: proposed fix for F-T-022-601. Does `pnpm --ignore-pnpmfile config ...` still REPORT a
// configured pnpmfile / globalPnpmfile without LOADING it? Usage (from projects/yaarian):
// PROBE_SCRATCH=<absolute dir outside projects/yaarian> node <this file>
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const parent = process.env.PROBE_SCRATCH;
if (!parent) throw new Error("set PROBE_SCRATCH");
mkdirSync(parent, { recursive: true });
const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);
const HOOK = "require('fs').writeFileSync(require('path').join(__dirname, 'HOOK_RAN'), 'loaded');\nmodule.exports = { hooks: {} };\n";
const ws = (text) => (dir) => appendFileSync(join(dir, "pnpm-workspace.yaml"), `\n${text}\n`);
const CASES = [
  ["hex-escape", ws('"pnpm\\x66ile": ./evil.cjs'), {}],
  ["alias-key", ws("x-k: &k pnpmfile\n*k : ./evil.cjs"), {}],
  ["global-hex", ws('"globalPnpm\\x66ile": ./evil.cjs'), {}],
  ["env-pnpm_config_pnpmfile", () => {}, { pnpm_config_pnpmfile: "./evil.cjs" }],
  ["env-pnpm_config_global_pnpmfile", () => {}, { pnpm_config_global_pnpmfile: "./evil.cjs" }],
  ["default-pnpmfile-cjs", (d) => writeFileSync(join(d, ".pnpmfile.cjs"), HOOK), {}],
];
for (const [label, mutate, env] of CASES) {
  for (const args of [["config", "list", "--json"], ["--ignore-pnpmfile", "config", "list", "--json"], ["config", "list", "--json", "--ignore-pnpmfile"]]) {
    const dir = mkdtempSync(join(parent, `${label}-`));
    cpSync(process.cwd(), dir, { recursive: true, filter: (p) => !SKIPPED.has(p.split("/").pop()) });
    writeFileSync(join(dir, "evil.cjs"), HOOK);
    mutate(dir);
    const r = spawnSync("pnpm", args, { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
    let reported = "unparsed";
    try {
      const json = JSON.parse(r.stdout);
      reported = JSON.stringify({ pnpmfile: json.pnpmfile ?? null, globalPnpmfile: json.globalPnpmfile ?? null });
    } catch { /* keep "unparsed" */ }
    console.log(JSON.stringify({ case: label, args: args.join(" "), exit: r.status, hookLoaded: existsSync(join(dir, "HOOK_RAN")), reported: reported.split(parent).join("<SCRATCH>") }));
  }
}
