// T-051 H1d review: the runtime packages computed from package-lock.json alone (not with the builder's script), with
// the optional ones and every optional peer that is installed. Usage: node lock-closure.mjs <package-lock.json>
import { readFileSync } from "node:fs";

const { packages } = JSON.parse(readFileSync(process.argv[2], "utf8"));
function find(from, name) {
  for (let at = from; ; at = at.includes("/node_modules/") ? at.slice(0, at.lastIndexOf("/node_modules/")) : "") {
    const path = `${at === "" ? "" : `${at}/`}node_modules/${name}`;
    if (packages[path]) return packages[path].link ? packages[path].resolved : path;
    if (at === "") return undefined;
  }
}
const seen = new Set();
const notes = [];
function keep(path) {
  if (seen.has(path)) return;
  seen.add(path);
  const p = packages[path];
  if (p.os || p.cpu || p.hasInstallScript) notes.push(`platform or script: ${path}`);
  for (const name of Object.keys({ ...p.dependencies, ...p.optionalDependencies, ...p.peerDependencies })) {
    const found = find(path, name);
    const optionalPeer = !(name in { ...p.dependencies, ...p.optionalDependencies }) && p.peerDependenciesMeta?.[name]?.optional === true;
    const optional = name in (p.optionalDependencies ?? {}) || optionalPeer;
    if (optional) notes.push(`optional: ${path} -> ${name}: ${found ?? "not in the lockfile"}`);
    if (found !== undefined && !optionalPeer) keep(found);
    else if (found === undefined && !optional) notes.push(`MISSING ${path} -> ${name}`);
  }
}
keep("services/backend"); keep("packages/shared");
const result = [...seen].filter((path) => path.includes("node_modules/")).sort();
console.log(result.join("\n"));
console.error(`count ${result.length}\n${notes.join("\n")}`);
