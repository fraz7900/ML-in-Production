// After every install (CI step; D-072, F-T-022-405, F-T-022-306): (1) every installed package that declares a
// preinstall/install/postinstall script has an explicit `allowBuilds: false` decision, and (2) none of those scripts
// ran: pnpm still lists each one as a pending build. ignoreScripts stays true; this is the check that notices a
// removed or changed decision and a script that ran anyway (pnpm's strictDepBuilds does not, because ignoreScripts
// short-circuits build handling). Usage (from projects/yaarian, after install): node scripts/check-installed-builds.mjs
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const LIFECYCLE = ["preinstall", "install", "postinstall"];

/** @returns {string[]} names of declared-build packages without an explicit `false` decision */
export function findUndecidedBuilds(declared, allowBuilds) {
  return [...new Set(declared.filter(({ name }) => allowBuilds[name] !== false).map(({ name }) => name))];
}

/** @returns {string[]} name@version of declared builds that pnpm does not list as pending (they may have run) */
export function findBuildsThatMayHaveRun(declared, pendingBuilds) {
  const pending = new Set(pendingBuilds);
  return declared.map(({ name, version }) => `${name}@${version}`).filter((id) => !pending.has(id));
}

function packageDirs(virtualStore) {
  const dirs = [];
  for (const entry of readdirSync(virtualStore)) {
    const nodeModules = `${virtualStore}/${entry}/node_modules`;
    if (!existsSync(nodeModules)) continue;
    for (const name of readdirSync(nodeModules)) {
      const candidates = name.startsWith("@") ? readdirSync(`${nodeModules}/${name}`).map((child) => `${nodeModules}/${name}/${child}`) : [`${nodeModules}/${name}`];
      dirs.push(...candidates.filter((dir) => !lstatSync(dir).isSymbolicLink()));
    }
  }
  return dirs;
}

/** Every real package directory of a hoisted (npm-shaped) tree, nested copies included. */
function hoistedPackageDirs(nodeModules) {
  const dirs = [];
  for (const entry of readdirSync(nodeModules)) {
    if (entry.startsWith(".")) continue;
    const children = entry.startsWith("@") ? readdirSync(`${nodeModules}/${entry}`).map((child) => `${nodeModules}/${entry}/${child}`) : [`${nodeModules}/${entry}`];
    for (const dir of children) {
      if (lstatSync(dir).isSymbolicLink() || !existsSync(`${dir}/package.json`)) continue;
      dirs.push(dir);
      if (existsSync(`${dir}/node_modules`)) dirs.push(...hoistedPackageDirs(`${dir}/node_modules`));
    }
  }
  return dirs;
}

/** Installed packages that declare a lifecycle script, in pnpm's isolated layout (.pnpm virtual store) or a hoisted tree. */
export function declaredBuilds(root) {
  const declared = [];
  // Both layouts are walked: pnpm's hoisted linker still leaves a `.pnpm` directory, and an isolated tree has few real
  // directories outside it. A package found twice is listed once.
  const dirs = [...(existsSync(`${root}node_modules/.pnpm`) ? packageDirs(`${root}node_modules/.pnpm`) : []), ...hoistedPackageDirs(`${root}node_modules`)];
  const seen = new Set();
  for (const dir of dirs) {
    if (!existsSync(`${dir}/package.json`)) continue;
    const manifest = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
    const script = LIFECYCLE.find((key) => manifest.scripts?.[key]);
    if (!script || seen.has(`${manifest.name}@${manifest.version}`)) continue;
    seen.add(`${manifest.name}@${manifest.version}`);
    declared.push({ name: manifest.name, version: manifest.version, script });
  }
  return declared;
}

function pendingBuilds(root) {
  const text = readFileSync(`${root}node_modules/.modules.yaml`, "utf8");
  const block = /"?pendingBuilds"?:\s*\[([^\]]*)\]/.exec(text);
  return block ? [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]) : [];
}

/** The D-072 check on one installed tree (isolated or hoisted). @returns {string[]} problems */
export function installedBuildProblems(root, allowBuilds) {
  const declared = declaredBuilds(root);
  return [
    ...findUndecidedBuilds(declared, allowBuilds).map((name) => `${name} declares an install script and has no allowBuilds: false decision`),
    ...findBuildsThatMayHaveRun(declared, pendingBuilds(root)).map((id) => `${id} declares an install script that pnpm does not list as pending: it may have run`),
  ];
}

/** The `allowBuilds` decisions pnpm resolves for a project directory. */
export function resolvedAllowBuilds(cwd) {
  const out = execFileSync("pnpm", ["config", "get", "allowBuilds", "--json"], { cwd, encoding: "utf8" }).trim();
  return out === "" ? {} : JSON.parse(out);
}

function main() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const declared = declaredBuilds(root);
  const problems = installedBuildProblems(root, resolvedAllowBuilds(root));
  if (problems.length > 0) {
    console.error(`installed build check FAILED:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`installed build check passed: ${declared.map(({ name, version, script }) => `${name}@${version} (${script})`).join(", ") || "no package declares an install script"}; none ran`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
