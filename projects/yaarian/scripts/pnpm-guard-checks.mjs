// Asserts the supply-chain guards pnpm actually resolves (T-022, D-026). pnpm 11 ignores .npmrc guard lines
// and NPM_CONFIG_*, and silently ignores misspelled workspace keys, so this reads `pnpm config`.
// Usage (from projects/yaarian): node scripts/check-pnpm-guards.mjs (the entry point; this module is its body).
// Fix pass 1: static checks of the config files run BEFORE any pnpm command (pnpm would load a configured hook
// on its first call); registry routes, hooks, age-floor exceptions and build decisions are checked as pnpm resolves them.
// Fix pass 4 (D-096): the static section also pins the bytes of the two project config files, forbids lockfileDir and
// every pnpmfile-related setting (files, environment, user and global config) and prints setting names only.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { externalConfigProblems, forbiddenSettingProblems, hookEnvProblems, pinnedConfigProblems, setsWorkspaceKey, yamlFeatureProblems } from "./pnpm-guard-static.mjs";
import { checkApprovedExcludes, checkExcludeList, loadApprovedExcludes } from "./pnpm-guard-exclude.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const MIN_AGE_MINUTES = 20160; // 14 days
const REGISTRY = "https://registry.npmjs.org/";
const BUILTIN_SCOPED_REGISTRIES = { "@jsr:registry": "https://npm.jsr.io/" }; // pnpm's own default; no locked package uses @jsr
// Packages reviewed and denied a build (D-026). Every one must be an explicit `false` in allowBuilds; a package that
// declares a lifecycle script and has no decision is found by scripts/verify-lock-signatures.mjs (before install)
// and scripts/check-installed-builds.mjs (after install).
const DENIED_BUILDS = ["@parcel/watcher", "esbuild", "fsevents"];
const problems = [];
const fail = (message) => problems.push(message);

// 1. Static checks of the raw config files, before pnpm runs at all.
const workspaceText = readFileSync(`${root}pnpm-workspace.yaml`, "utf8");
const setsKey = (key) => setsWorkspaceKey(workspaceText, key);
// Only plain YAML keys and values are allowed (escapes, aliases, anchors, tags and complex keys can hide a hook key), and
// no hook or config dependency may come from the environment: all of this is checked before any pnpm call.
const npmrcText = readFileSync(`${root}.npmrc`, "utf8");
for (const problem of [
  ...pinnedConfigProblems((name) => readFileSync(`${root}${name}`)),
  ...forbiddenSettingProblems(workspaceText, "pnpm-workspace.yaml"),
  ...forbiddenSettingProblems(npmrcText, ".npmrc"),
  ...yamlFeatureProblems(workspaceText),
  ...hookEnvProblems(process.env),
  ...externalConfigProblems(process.env),
]) {
  fail(problem);
}
for (const key of ["pnpmfile", "globalPnpmfile", "configDependencies"]) {
  if (setsKey(key)) fail(`pnpm-workspace.yaml sets ${key}: hooks and config dependencies run code on every pnpm call and are not allowed`);
}
if (/^\s*(global-)?pnpmfile\s*=/m.test(npmrcText)) fail(".npmrc sets a pnpmfile: hooks are not allowed");
for (const key of ["registries", "namedRegistries"]) {
  if (setsKey(key)) fail(`pnpm-workspace.yaml sets ${key}: a scoped registry route is not allowed (registry only, PROJECT.md Dependencies)`);
}
for (const line of npmrcText.split("\n")) {
  const key = line.split("=")[0].trim();
  if (/^@[^:\s]+:registry$/.test(key)) fail(`.npmrc sets a scoped registry (${key}): only ${REGISTRY} is allowed`);
}
if (readdirSync(root).some((name) => name.startsWith(".pnpmfile"))) fail(".pnpmfile.* hooks are not allowed");

// A configured hook or config dependency runs code on the first pnpm call, so stop here before any pnpm command
// (F-T-022-402): the rejected hook must never be loaded by the guard itself.
function finish() {
  if (problems.length === 0) return;
  console.error(`pnpm guard check FAILED:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
finish();

// 2. What pnpm resolves (project, workspace, user and global config together).
// A failing pnpm call (for example a workspace file pnpm cannot parse) fails closed with a fixed message: the thrown
// error would print absolute paths and a stack trace (F-T-022-605).
function pnpmJson(args) {
  try {
    const out = execFileSync("pnpm", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    return out === "" ? undefined : JSON.parse(out);
  } catch (error) {
    // Only pnpm's own "(line:column)" survives: its message can carry paths or hosts (F-T-022-605, 803).
    const location = /\((\d+:\d+)\)/.exec(`${error.stderr ?? ""}`)?.[1];
    fail(`pnpm ${args.slice(0, 2).join(" ")} failed: pnpm could not read this project's configuration${location ? ` (${location})` : ""}`);
    finish();
    return undefined;
  }
}
const resolved = pnpmJson(["config", "list", "--json"]) ?? {};
const pnpmConfig = (key) => (key in resolved ? resolved[key] : pnpmJson(["config", "get", key, "--json"]));

// Hooks set outside the repository (user or global config) can only be seen as pnpm resolves them; the message does not
// print the path, which would be an absolute location on the runner or a developer machine.
for (const key of ["pnpmfile", "globalPnpmfile"]) {
  if (pnpmConfig(key)) fail(`${key} is configured by the user or global pnpm config: hooks are not allowed`);
}
const configDependencies = pnpmConfig("configDependencies");
if (configDependencies && Object.keys(configDependencies).length > 0) fail("configDependencies is non-empty: config dependencies run code and are not allowed");
for (const [key, value] of Object.entries(resolved)) {
  if (/^@[^:]+:registry$/.test(key) && BUILTIN_SCOPED_REGISTRIES[key] !== value) fail(`scoped registry ${key} is routed away from ${REGISTRY}: only ${REGISTRY} is allowed`);
}

const expected = {
  minimumReleaseAgeStrict: true, ignoreScripts: true, strictDepBuilds: true, blockExoticSubdeps: true,
  ignoreCompatibilityDb: true, verifyStoreIntegrity: true, saveExact: true, verifyDepsBeforeRun: "error",
  pmOnFail: "error", registry: REGISTRY,
};
for (const [key, want] of Object.entries(expected)) {
  const got = pnpmConfig(key);
  if (got === want) continue;
  // The registry value can be a private host from the user config: name the setting only (F-T-022-803).
  fail(key === "registry" ? `registry is not ${REGISTRY}` : `${key} is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
}
const age = pnpmConfig("minimumReleaseAge");
if (!(age >= MIN_AGE_MINUTES)) fail(`minimumReleaseAge is ${age}, expected >= ${MIN_AGE_MINUTES}`);
if (pnpmConfig("dangerouslyAllowAllBuilds") === true) fail("dangerouslyAllowAllBuilds must not be true");
const allowBuilds = pnpmConfig("allowBuilds") ?? {};
for (const name of DENIED_BUILDS) {
  if (allowBuilds[name] !== false) fail(`allowBuilds must deny ${name} explicitly (${name}: false), found ${JSON.stringify(allowBuilds[name])}`);
}
for (const [name, allowed] of Object.entries(allowBuilds)) {
  if (allowed !== false) fail(`allowBuilds approves ${name} without a human decision`);
  else if (!DENIED_BUILDS.includes(name)) fail(`allowBuilds has an unreviewed entry ${name}: add it to DENIED_BUILDS in this script with the decision that reviewed it`);
}

const manifest = JSON.parse(readFileSync(`${root}package.json`, "utf8"));
if (!/^pnpm@11\.29\.0\+sha512\.[0-9a-f]{128}$/.test(manifest.packageManager ?? "")) fail("packageManager must pin pnpm@11.29.0 with its sha512");
if (manifest.devEngines) fail("devEngines.packageManager makes pnpm ignore the packageManager sha512 pin");
if (manifest.engines?.npm !== "please-use-pnpm") fail('engines.npm must be "please-use-pnpm" (npm refuses to install here)');
if (!/^engine-strict=true$/m.test(npmrcText)) fail(".npmrc must set engine-strict=true");
if (existsSync(`${root}package-lock.json`)) fail("package-lock.json must not exist");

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
  if (/^\s+resolution:/.test(line) && !/^\s+resolution: \{integrity: sha512-[A-Za-z0-9+/=]+\}$/.test(line)) fail("pnpm-lock.yaml has a resolution that is not an integrity-only registry resolution");
}
for (const section of ["overrides", "patchedDependencies", "registries", "namedRegistries", "pnpmfileChecksum"]) {
  if (new RegExp(`^${section}:`, "m").test(lockText)) fail(`pnpm-lock.yaml has a ${section} section`);
}
// Effective registry of every scope that appears in the lockfile (the lockfile holds integrity only, no URLs).
const lockScopes = new Set([...lockEntries].filter((entry) => entry.startsWith("@")).map((entry) => entry.split("/")[0]));
for (const scope of lockScopes) {
  const route = resolved[`${scope}:registry`] ?? BUILTIN_SCOPED_REGISTRIES[`${scope}:registry`] ?? REGISTRY;
  if (route !== REGISTRY) fail(`locked scope ${scope} would be fetched from somewhere other than ${REGISTRY}`);
}

const excludes = pnpmConfig("minimumReleaseAgeExclude") ?? [];
const today = new Date().toISOString().slice(0, 10);
for (const problem of checkExcludeList(excludes, lockEntries, today)) fail(problem);
for (const problem of checkApprovedExcludes(excludes, loadApprovedExcludes())) fail(problem);
const peerRules = pnpmConfig("peerDependencyRules")?.allowedVersions ?? {};
if (JSON.stringify(peerRules) !== JSON.stringify({ "react-dom>react": "19.3.0" })) {
  fail(`peerDependencyRules.allowedVersions must be exactly {"react-dom>react": "19.3.0"} (D-052), found ${JSON.stringify(peerRules)}`);
}

finish();
console.log(`pnpm guard check passed (minimumReleaseAge ${age}, ${lockEntries.size} locked packages)`);
