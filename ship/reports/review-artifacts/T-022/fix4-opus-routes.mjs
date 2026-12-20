// T-022 fix-pass-4 Opus check (D-096): hook routes the sha256 pins do NOT cover.
// For each case: copy the project (no node_modules), plant a marker hook, mutate, run the guard through a pnpm wrapper
// that counts launches, then in a FRESH copy run `pnpm config list --json` (control: does pnpm 11.29.0 itself load it?).
// A case is a defect when the guard exits 0 while pnpm honours the route, or when the marker appears in the GUARD copy
// (a hook ran before the guard rejected it).
// Usage (from projects/yaarian at b05b464, pinned pnpm 11.29.0 first on PATH): SCRATCH=<abs dir> node <this file>
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const parent = process.env.SCRATCH;
if (!parent) throw new Error("set SCRATCH");
const realPnpm = spawnSync("sh", ["-c", "command -v pnpm"], { encoding: "utf8" }).stdout.trim();
if (spawnSync(realPnpm, ["--version"], { encoding: "utf8", cwd: parent }).stdout.trim() !== "11.29.0") throw new Error("need pnpm 11.29.0");
const HOOK = "require('fs').writeFileSync(require('path').join(__dirname, 'HOOK_RAN'), 'loaded');\nmodule.exports = { hooks: {} };\n";
const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);

const xdgFile = (file, body) => (dir) => {
  mkdirSync(join(dir, "xdg", "pnpm"), { recursive: true });
  writeFileSync(join(dir, "xdg", "pnpm", file), body.replaceAll("<DIR>", dir));
};
const userNpmrc = (body) => (dir) => writeFileSync(join(dir, "home", ".npmrc"), body.replaceAll("<DIR>", dir));
const pkgPnpm = (field) => (dir) => {
  const file = join(dir, "package.json");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, `${JSON.stringify({ ...manifest, pnpm: field }, null, 2)}\n`);
};
const PAD = `# ${"x".repeat(200)}\n`.repeat(5500); // > 1 MiB of comments

const CASES = [
  // global config (pnpm 11 honours globalPnpmfile from $XDG_CONFIG_HOME/pnpm/config.yaml; r2-astra matrix)
  ["xdg-config-yaml-plain (control: rejected)", xdgFile("config.yaml", "globalPnpmfile: <DIR>/evil.cjs\n")],
  ["xdg-config-yaml-hex-escaped-key", xdgFile("config.yaml", '"globalPnpm\\x66ile": <DIR>/evil.cjs\n')],
  ["xdg-config-yaml-unicode-escaped-key", xdgFile("config.yaml", '"globalPnpmfil\\u0065": <DIR>/evil.cjs\n')],
  ["xdg-config-yaml-env-fallback-key", xdgFile("config.yaml", "globalPnpm${UNSET_FIX4_OPUS:-file}: <DIR>/evil.cjs\n")],
  ["xdg-config-yaml-over-1MiB", xdgFile("config.yaml", `${PAD}globalPnpmfile: <DIR>/evil.cjs\n`)],
  ["xdg-rc-env-fallback-key", xdgFile("rc", "global-pnpm${UNSET_FIX4_OPUS:-file}=<DIR>/evil.cjs\n")],
  // user config
  ["user-npmrc-global-pnpmfile (honoured?)", userNpmrc("global-pnpmfile=<DIR>/evil.cjs\n")],
  // project files the pins do not cover
  ["package.json pnpm.pnpmfile", pkgPnpm({ pnpmfile: "./evil.cjs" })],
  ["package.json pnpm.globalPnpmfile", pkgPnpm({ globalPnpmfile: "./evil.cjs" })],
  ["subfolder pnpm-workspace.yaml (guard run from root)", (dir) => writeFileSync(join(dir, "services", "pnpm-workspace.yaml"), "pnpmfile: ../evil.cjs\n")],
  ["workspace package .pnpmfile.cjs", (dir) => writeFileSync(join(dir, "services", "backend", ".pnpmfile.cjs"), HOOK)],
];

function copy(label, mutate) {
  const dir = mkdtempSync(join(parent, `${label.replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}-`));
  cpSync(root, dir, { recursive: true, filter: (p) => !SKIPPED.has(p.split("/").pop()) });
  writeFileSync(join(dir, "evil.cjs"), HOOK);
  mkdirSync(join(dir, "home"), { recursive: true });
  mkdirSync(join(dir, "xdg"), { recursive: true });
  mkdirSync(join(dir, "bin"), { recursive: true });
  writeFileSync(join(dir, "bin", "pnpm"), `#!/bin/sh\necho call >> "${dir}/PNPM_CALLS"\nexec "${realPnpm}" "$@"\n`);
  chmodSync(join(dir, "bin", "pnpm"), 0o755);
  mutate(dir);
  return dir;
}
const envFor = (dir) => ({ ...process.env, HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "xdg"), PATH: `${join(dir, "bin")}:${process.env.PATH}` });
const calls = (dir) => (existsSync(join(dir, "PNPM_CALLS")) ? readFileSync(join(dir, "PNPM_CALLS"), "utf8").split("\n").filter(Boolean).length : 0);

for (const [label, mutate] of CASES) {
  const g = copy(label, mutate);
  const guard = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: g, encoding: "utf8", env: envFor(g) });
  const p = copy(label, mutate);
  spawnSync("pnpm", ["config", "list", "--json"], { cwd: p, encoding: "utf8", env: envFor(p) });
  const out = (guard.stdout + guard.stderr).split(parent).join("<SCRATCH>");
  console.log(JSON.stringify({
    case: label, guardExit: guard.status, guardPnpmCalls: calls(g), hookRanInGuard: existsSync(join(g, "HOOK_RAN")),
    pnpmHonoursIt: existsSync(join(p, "HOOK_RAN")), firstLine: out.trim().split("\n").slice(0, 2).join(" | "),
  }));
}
appendFileSync(join(parent, "routes-done"), "done\n");
