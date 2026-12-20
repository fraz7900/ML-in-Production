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

export function declaredBuilds(root) {
  const declared = [];
  for (const dir of packageDirs(`${root}node_modules/.pnpm`)) {
    if (!existsSync(`${dir}/package.json`)) continue;
    const manifest = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
    const script = LIFECYCLE.find((key) => manifest.scripts?.[key]);
    if (script) declared.push({ name: manifest.name, version: manifest.version, script });
  }
  return declared;
}

function pendingBuilds(root) {
  const text = readFileSync(`${root}node_modules/.modules.yaml`, "utf8");
  const block = /"?pendingBuilds"?:\s*\[([^\]]*)\]/.exec(text);
  return block ? [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]) : [];
}

function main() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const out = execFileSync("pnpm", ["config", "get", "allowBuilds", "--json"], { cwd: root, encoding: "utf8" }).trim();
  const allowBuilds = out === "" ? {} : JSON.parse(out);
  const declared = declaredBuilds(root);
  const problems = [
    ...findUndecidedBuilds(declared, allowBuilds).map((name) => `${name} declares an install script and has no allowBuilds: false decision`),
    ...findBuildsThatMayHaveRun(declared, pendingBuilds(root)).map((id) => `${id} declares an install script that pnpm does not list as pending: it may have run`),
  ];
  if (problems.length > 0) {
    console.error(`installed build check FAILED:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`installed build check passed: ${declared.map(({ name, version, script }) => `${name}@${version} (${script})`).join(", ") || "no package declares an install script"}; none ran`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
