// T-022 fix-pass-3 Opus check (D-089): for every spelling of a hook, is it (a) honoured by pnpm 11.29.0, (b) loaded by
// the guard at dd8b4d7 before it rejects, (c) rejected? Also: false positives of the plain-key allow rule.
// Usage (from projects/yaarian of the PR checkout): PROBE_SCRATCH=<absolute dir outside projects/yaarian> node <this file>
// Each case: copy the project (no node_modules), mutate it, run the guard (exit code, did HOOK_RAN appear), then in a
// fresh copy run `pnpm config list --json` to see whether pnpm itself honours the setting.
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
const wsRaw = (text) => (dir) => appendFileSync(join(dir, "pnpm-workspace.yaml"), text);
const xdg = (file, body) => (dir) => {
  mkdirSync(join(dir, "xdg", "pnpm"), { recursive: true });
  writeFileSync(join(dir, "xdg", "pnpm", file), body.replaceAll("<DIR>", dir));
};
const CASES = [
  // spellings listed by the fix-2 reviewer
  ["plain", ws("pnpmfile: ./evil.cjs")],
  ["double-quoted", ws('"pnpmfile": ./evil.cjs')],
  ["single-quoted", ws("'pnpmfile': ./evil.cjs")],
  ["flow", ws("{ pnpmfile: ./evil.cjs }")],
  ["flow-json-no-space", ws('{"pnpmfile":./evil.cjs}')],
  ["explicit-key", ws("? pnpmfile\n: ./evil.cjs")],
  ["explicit-block-scalar-key", ws("? |-\n  pnpmfile\n: ./evil.cjs")],
  ["tag-key", ws("!!str pnpmfile: ./evil.cjs")],
  ["hex-escape", ws('"pnpm\\x66ile": ./evil.cjs')],
  ["unicode-escape", ws('"pnpmfil\\u0065": ./evil.cjs')],
  ["quoted-line-fold", ws('"pnpm\\\n  file": ./evil.cjs')],
  ["alias-key", ws("x-k: &k pnpmfile\n*k : ./evil.cjs")],
  ["anchored-value-alias", ws("x-v: &v ./evil.cjs\npnpmfile: *v")],
  // further YAML forms
  ["merge-key-flow", ws("<<: { pnpmfile: ./evil.cjs }")],
  ["merge-key-block", ws("<<:\n  pnpmfile: ./evil.cjs")],
  ["multi-document-second", ws("---\npnpmfile: ./evil.cjs")],
  ["single-quote-doubling", ws("'pnpm''file': ./evil.cjs")],
  ["multiline-plain-quoted-key", ws('"pnpm\n  file": ./evil.cjs')],
  ["tab-before-colon", ws("pnpmfile\t: ./evil.cjs")],
  ["cr-only-line-end", wsRaw("\rpnpmfile: ./evil.cjs\r")],
  ["nel-line-break", wsRaw("\nx-nel: 1\u0085pnpmfile: ./evil.cjs\n")],
  ["ls-line-break", wsRaw("\nx-ls: 1\u2028pnpmfile: ./evil.cjs\n")],
  ["bom-prefixed-key", wsRaw("\n\ufeffpnpmfile: ./evil.cjs\n")],
  ["configDependencies-plain", ws("configDependencies:\n  evil: 1.0.0+sha512-AAAA")],
  ["globalPnpmfile-plain", ws("globalPnpmfile: ./evil.cjs")],
  // other files
  ["npmrc-pnpmfile", (d) => appendFileSync(join(d, ".npmrc"), "\npnpmfile=./evil.cjs\n")],
  ["npmrc-global-pnpmfile", (d) => appendFileSync(join(d, ".npmrc"), "\nglobal-pnpmfile=./evil.cjs\n")],
  ["default-pnpmfile-cjs", (d) => writeFileSync(join(d, ".pnpmfile.cjs"), HOOK)],
  ["default-pnpmfile-mjs", (d) => writeFileSync(join(d, ".pnpmfile.mjs"), HOOK_MJS)],
  ["workspace-yml-extension", (d) => writeFileSync(join(d, "pnpm-workspace.yml"), "pnpmfile: ./evil.cjs\n")],
  // environment
  ["env-pnpm_config_pnpmfile", () => {}, { pnpm_config_pnpmfile: "./evil.cjs" }],
  ["env-PNPM_CONFIG_PNPMFILE", () => {}, { PNPM_CONFIG_PNPMFILE: "./evil.cjs" }],
  ["env-pnpm_config_global_pnpmfile", () => {}, { pnpm_config_global_pnpmfile: "./evil.cjs" }],
  ["env-Pnpm_Config_GlobalPnpmfile", () => {}, { Pnpm_Config_GlobalPnpmfile: "./evil.cjs" }],
  ["env-npm_config_pnpmfile", () => {}, { npm_config_pnpmfile: "./evil.cjs" }],
  // user/global config (outside the repo; pre-existing, documented as 'checked as resolved')
  ["xdg-global-rc", xdg("rc", "pnpmfile=<DIR>/evil.cjs\n"), { XDG_CONFIG_HOME: "<DIR>/xdg" }],
  ["xdg-global-config-yaml", xdg("config.yaml", "pnpmfile: <DIR>/evil.cjs\n"), { XDG_CONFIG_HOME: "<DIR>/xdg" }],
];

// Legitimate edits that must NOT be refused by the static allow rule (false-positive check).
const LEGIT = [
  ["committed-file", () => {}],
  ["negated-package-glob-quoted", ws("# exclude\nx-legit-1:\n  - '!**/test/**'")],
  ["inline-comment-with-backslash", ws("x-legit-2: 1  # see C:\\path")],
  ["inline-comment-with-bang", ws("x-legit-3: 1  # !important")],
  ["inline-comment-with-star-word", ws("x-legit-4: 1  # *note*")],
  ["inline-comment-with-ampersand", ws("x-legit-5: 1  # R&D &co")],
  ["leading-document-marker", (d) => writeFileSync(join(d, "pnpm-workspace.yaml"), `---\n${readFileSync(join(d, "pnpm-workspace.yaml"), "utf8")}`)],
  ["glob-star-quoted-value", ws("x-legit-6:\n  - '*eslint*'")],
  ["url-with-ampersand", ws("x-legit-7: https://example.invalid/?a=1&b=2")],
];

const sub = (env, dir) => Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v.replaceAll("<DIR>", dir)]));
function copy(label, mutate) {
  const dir = mkdtempSync(join(parent, `${label}-`));
  cpSync(root, dir, { recursive: true, filter: (p) => !SKIPPED.has(p.split("/").pop()) });
  writeFileSync(join(dir, "evil.cjs"), HOOK);
  mutate(dir);
  return dir;
}
const redact = (text) => text.split(parent).join("<SCRATCH>").split(homedir()).join("<HOME>");
const firstLines = (text) => redact(text.trim()).split("\n").filter((l) => !l.startsWith("[WARN]")).slice(0, 3).join(" | ");

console.log("# hook cases");
for (const [label, mutate, env = {}] of CASES) {
  const g = copy(`${label}-guard`, mutate);
  const guard = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: g, encoding: "utf8", env: { ...process.env, ...sub(env, g) } });
  const p = copy(`${label}-pnpm`, mutate);
  spawnSync("pnpm", ["config", "list", "--json"], { cwd: p, encoding: "utf8", env: { ...process.env, ...sub(env, p) } });
  console.log(JSON.stringify({
    case: label, guardExit: guard.status, hookLoadedByGuard: existsSync(join(g, "HOOK_RAN")),
    pnpmHonoursIt: existsSync(join(p, "HOOK_RAN")), guardStderr: firstLines(guard.stderr),
  }));
}
console.log("# legitimate edits (want guardExit 0)");
for (const [label, mutate] of LEGIT) {
  const g = copy(`${label}-legit`, mutate);
  const guard = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: g, encoding: "utf8" });
  console.log(JSON.stringify({ case: label, guardExit: guard.status, guardStderr: firstLines(guard.stderr) }));
}
