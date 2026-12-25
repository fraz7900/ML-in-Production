// What the lockfile says about every ajv and ajv-formats, and who asks for them.
import { readFileSync } from "node:fs";
const { packages } = JSON.parse(readFileSync(new URL("../../projects/yaarian/package-lock.json", import.meta.url), "utf8"));
for (const [path, p] of Object.entries(packages)) {
  if (/node_modules\/(ajv|ajv-formats)$/.test(path)) {
    console.log(path, p.version, { dev: p.dev, optional: p.optional, peer: p.peer, devOptional: p.devOptional, dependencies: p.dependencies, peerDependencies: p.peerDependencies, meta: p.peerDependenciesMeta });
  }
}
for (const [path, p] of Object.entries(packages)) {
  for (const kind of ["dependencies", "peerDependencies", "devDependencies"]) if (p[kind]?.ajv) console.log("asks", path || "(root)", kind, p[kind].ajv);
}
