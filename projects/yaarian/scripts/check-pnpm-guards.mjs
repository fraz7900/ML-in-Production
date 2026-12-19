// Asserts the supply-chain guards pnpm actually resolves (T-022, D-026). pnpm 11 ignores .npmrc guard lines
// and NPM_CONFIG_*, and silently ignores misspelled workspace keys, so this reads `pnpm config get`.
// Usage (from projects/yaarian): node scripts/check-pnpm-guards.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkExcludeList } from "./pnpm-guard-exclude.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const MIN_AGE_MINUTES = 20160; // 14 days
const REGISTRY = "https://registry.npmjs.org/";
const problems = [];
const fail = (message) => problems.push(message);

function pnpmConfig(key) {
  const out = execFileSync("pnpm", ["config", "get", key, "--json"], { cwd: root, encoding: "utf8" }).trim();
  return out === "" ? undefined : JSON.parse(out);
}

const expected = {
  minimumReleaseAgeStrict: true, ignoreScripts: true, strictDepBuilds: true, blockExoticSubdeps: true,
  ignoreCompatibilityDb: true, verifyStoreIntegrity: true, saveExact: true, verifyDepsBeforeRun: "error",
  pmOnFail: "error", registry: REGISTRY,
};
for (const [key, want] of Object.entries(expected)) {
  const got = pnpmConfig(key);
  if (got !== want) fail(`${key} is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
}
const age = pnpmConfig("minimumReleaseAge");
if (!(age >= MIN_AGE_MINUTES)) fail(`minimumReleaseAge is ${age}, expected >= ${MIN_AGE_MINUTES}`);
if (pnpmConfig("dangerouslyAllowAllBuilds") === true) fail("dangerouslyAllowAllBuilds must not be true");
const approvedBuilds = Object.entries(pnpmConfig("allowBuilds") ?? {}).filter(([, allowed]) => allowed !== false);
if (approvedBuilds.length > 0) fail(`allowBuilds approves builds without a human decision: ${approvedBuilds.map(([n]) => n)}`);

const manifest = JSON.parse(readFileSync(`${root}package.json`, "utf8"));
if (!/^pnpm@11\.29\.0\+sha512\.[0-9a-f]{128}$/.test(manifest.packageManager ?? "")) fail("packageManager must pin pnpm@11.29.0 with its sha512");
if (manifest.devEngines) fail("devEngines.packageManager makes pnpm ignore the packageManager sha512 pin");
if (manifest.engines?.npm !== "please-use-pnpm") fail('engines.npm must be "please-use-pnpm" (npm refuses to install here)');
if (!/^engine-strict=true$/m.test(readFileSync(`${root}.npmrc`, "utf8"))) fail(".npmrc must set engine-strict=true");
if (existsSync(`${root}package-lock.json`)) fail("package-lock.json must not exist");
if (readdirSync(root).some((name) => name.startsWith(".pnpmfile"))) fail(".pnpmfile.* hooks are not allowed");

for (const dir of ["packages", "services", "apps"]) {
  for (const workspace of readdirSync(`${root}${dir}`)) {
    const file = `${root}${dir}/${workspace}/package.json`;
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(readFileSync(file, "utf8"));
    for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
      for (const [name, spec] of Object.entries(pkg[section] ?? {})) {
        if (name.startsWith("@yaarian/") && !spec.startsWith("workspace:")) fail(`${pkg.name}: ${name} must be workspace:*, found ${spec}`);
      }
    }
  }
}

const lockText = readFileSync(`${root}pnpm-lock.yaml`, "utf8");
const lockEntries = new Set([...lockText.matchAll(/^ {2}'?((?:@[^/\s']+\/)?[^@\s']+@\d[^\s':]*)'?:$/gm)].map((m) => m[1]));
for (const line of lockText.split("\n")) {
  if (/^\s+resolution:/.test(line) && !/^\s+resolution: \{integrity: sha512-[A-Za-z0-9+/=]+\}$/.test(line)) fail(`non-registry resolution: ${line.trim()}`);
}
for (const section of ["overrides", "patchedDependencies", "registries", "namedRegistries", "pnpmfileChecksum"]) {
  if (new RegExp(`^${section}:`, "m").test(lockText)) fail(`pnpm-lock.yaml has a ${section} section`);
}
const today = new Date().toISOString().slice(0, 10);
for (const problem of checkExcludeList(pnpmConfig("minimumReleaseAgeExclude") ?? [], lockEntries, today)) fail(problem);
const peerRules = pnpmConfig("peerDependencyRules")?.allowedVersions ?? {};
if (JSON.stringify(peerRules) !== JSON.stringify({ "react-dom>react": "19.3.0" })) {
  fail(`peerDependencyRules.allowedVersions must be exactly {"react-dom>react": "19.3.0"} (D-052), found ${JSON.stringify(peerRules)}`);
}

if (problems.length > 0) {
  console.error(`pnpm guard check FAILED:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`pnpm guard check passed (minimumReleaseAge ${age}, ${lockEntries.size} locked packages)`);
