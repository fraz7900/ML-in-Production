// T-051 H1e review: from package-lock.json alone, (a) the runtime packages and (b) what `npm ci --omit=dev --workspace
// shared --workspace backend` leaves (the runtime and the not-dev ones that the two workspaces' dev tools reach).
// Writes names.txt (b). Usage: node start-names.mjs <package-lock.json>
import { readFileSync, writeFileSync } from "node:fs";

const { packages } = JSON.parse(readFileSync(process.argv[2], "utf8"));
function find(from, name) {
  for (let at = from; ;) {
    const path = `${at === "" ? "" : `${at}/`}node_modules/${name}`;
    if (packages[path]) return packages[path].link ? packages[path].resolved : path;
    if (at === "") return undefined;
    at = at.includes("/node_modules/") ? at.slice(0, at.lastIndexOf("/node_modules/")) : "";
  }
}
function reach(withDev) {
  const seen = new Set();
  const walk = (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    const p = packages[path];
    const dev = withDev && !path.includes("node_modules/") ? p.devDependencies : {};
    for (const name of Object.keys({ ...p.dependencies, ...p.optionalDependencies, ...p.peerDependencies, ...dev })) {
      if (!withDev && p.peerDependenciesMeta?.[name]?.optional && !(name in { ...p.dependencies, ...p.optionalDependencies })) continue;
      const found = find(path, name);
      if (found) walk(found);
    }
  };
  walk("services/backend"); walk("packages/shared");
  return [...seen].filter((path) => path.includes("node_modules/")).sort();
}
const fits = (p) => (!p.os || p.os.includes("linux")) && (!p.cpu || p.cpu.includes("x64")) && (!p.libc || p.libc.includes("glibc"));
const runtime = reach(false);
const start = reach(true).filter((path) => (runtime.includes(path) || !packages[path].dev) && fits(packages[path]));
writeFileSync(new URL("names.txt", import.meta.url), `${start.join("\n")}\n`);
console.log("runtime", runtime.length, "start", start.length, "outside node_modules at the root:", start.filter((path) => !path.startsWith("node_modules/")));
console.log("runtime packages for some platforms only:", runtime.filter((path) => packages[path].os || packages[path].cpu || packages[path].libc));
console.log("optional packages at run time:", runtime.filter((path) => packages[path].optional), "in a bundle:", runtime.filter((path) => packages[path].inBundle));
const twice = runtime.filter((path) => path.split("node_modules/").length > 2);
console.log("nested at run time:", twice.map((path) => `${path} ${packages[path].version}`));
