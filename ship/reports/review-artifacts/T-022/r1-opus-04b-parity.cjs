// Independent reviewer parity check (T-022 round 1, Opus). Not the PR's lockfile-diff.mjs.
// Usage: node parity.cjs <js-yaml dir> <package-lock.json> <pnpm-lock.yaml>
// Compares (1) name@version -> integrity sets, (2) the dependency graph: for every name@version, the
// name -> version each dependency edge resolves to, npm (node resolution over the package-lock tree) vs pnpm snapshots.
"use strict";
const fs = require("node:fs");
const yaml = require(process.argv[2]);
const npmLock = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const docs = yaml.loadAll(fs.readFileSync(process.argv[4], "utf8"));
if (docs.length !== 2) throw new Error(`expected 2 YAML documents, got ${docs.length}`);
const [envDoc, mainDoc] = docs;

const pkgs = npmLock.packages;
const npmIds = new Map();
const nameAt = (key, e) => e.name ?? key.slice(key.lastIndexOf("node_modules/") + 13);
for (const [key, e] of Object.entries(pkgs)) {
  if (!key.includes("node_modules/") || e.link) continue;
  npmIds.set(`${nameAt(key, e)}@${e.version}`, e.integrity);
}
// node resolution: from directory `key`, find node_modules/<dep> walking up
function npmResolve(fromKey, dep) {
  let base = fromKey;
  for (;;) {
    const candidate = base ? `${base}/node_modules/${dep}` : `node_modules/${dep}`;
    if (pkgs[candidate]) {
      const e = pkgs[candidate];
      if (e.link) return `link:${e.resolved}`;
      return `${nameAt(candidate, e)}@${e.version}`;
    }
    if (!base) return undefined;
    const i = base.lastIndexOf("/node_modules/");
    base = i === -1 ? (base.startsWith("node_modules/") ? "" : "") : base.slice(0, i);
  }
}
const npmEdges = new Map();
for (const [key, e] of Object.entries(pkgs)) {
  if (!key.includes("node_modules/") || e.link) continue;
  const id = `${nameAt(key, e)}@${e.version}`;
  // pnpm snapshots list resolved peers among dependencies, so npm's resolved peers are edges too.
  const deps = { ...(e.peerDependencies ?? {}), ...(e.dependencies ?? {}), ...(e.optionalDependencies ?? {}) };
  const optional = new Set([...Object.keys(e.optionalDependencies ?? {}),
    ...Object.entries(e.peerDependenciesMeta ?? {}).filter(([, m]) => m.optional).map(([n]) => n)]);
  const set = npmEdges.get(id) ?? new Set();
  for (const d of Object.keys(deps)) {
    const r = npmResolve(key, d);
    if (r === undefined) { if (!optional.has(d)) set.add(`${d}=>UNRESOLVED`); continue; }
    set.add(`${d}=>${r}`);
  }
  npmEdges.set(id, set);
}

const stripPeers = (v) => String(v).replace(/\(.*$/, "");
const pnpmIds = new Map();
for (const [key, e] of Object.entries(mainDoc.packages)) pnpmIds.set(key, e.resolution?.integrity ?? `NON-INTEGRITY:${JSON.stringify(e.resolution)}`);
const envIds = new Set(Object.keys(envDoc.packages ?? {}));
const pnpmEdges = new Map();
for (const [key, e] of Object.entries(mainDoc.snapshots)) {
  const id = stripPeers(key);
  const set = pnpmEdges.get(id) ?? new Set();
  for (const [d, v] of Object.entries({ ...(e.dependencies ?? {}), ...(e.optionalDependencies ?? {}) })) {
    const ver = stripPeers(v);
    set.add(`${d}=>${ver.includes("@") && !ver.startsWith("link:") ? ver : `${d}@${ver}`}`);
  }
  pnpmEdges.set(id, set);
}

const out = [];
const onlyNpm = [...npmIds.keys()].filter((k) => !pnpmIds.has(k));
const onlyPnpm = [...pnpmIds.keys()].filter((k) => !npmIds.has(k));
const integ = [...npmIds.keys()].filter((k) => pnpmIds.has(k) && pnpmIds.get(k) !== npmIds.get(k));
out.push(`npm unique name@version: ${npmIds.size}; pnpm main-document packages: ${pnpmIds.size}; pnpm env-document (pnpm itself): ${envIds.size}`);
out.push(`only-in-npm (${onlyNpm.length}): ${onlyNpm.join(", ")}`);
out.push(`only-in-pnpm (${onlyPnpm.length}): ${onlyPnpm.join(", ")}`);
out.push(`integrity-mismatch (${integ.length}): ${integ.join(", ")}`);
const nonIntegrity = [...pnpmIds.entries()].filter(([, v]) => !String(v).startsWith("sha512-"));
out.push(`pnpm non-sha512 resolutions (${nonIntegrity.length}): ${nonIntegrity.map(([k]) => k).join(", ")}`);
// graph
const graphDiffs = [];
for (const [id, set] of npmEdges) {
  const p = pnpmEdges.get(id);
  if (!p) { if (pnpmIds.has(id)) graphDiffs.push(`${id}: no pnpm snapshot`); continue; }
  for (const edge of set) if (!p.has(edge)) graphDiffs.push(`${id}: npm ${edge} | pnpm ${[...p].filter((x) => x.startsWith(edge.split("=>")[0] + "=>")).join(" ") || "(absent)"}`);
  for (const edge of p) if (!set.has(edge) && ![...set].some((x) => x.startsWith(edge.split("=>")[0] + "=>"))) graphDiffs.push(`${id}: pnpm-only edge ${edge}`);
}
out.push(`dependency-edge differences (${graphDiffs.length}):`);
for (const g of graphDiffs.sort()) out.push(`  ${g}`);
// importers
for (const [imp, e] of Object.entries(mainDoc.importers)) {
  for (const sec of ["dependencies", "devDependencies", "optionalDependencies"]) {
    for (const [d, spec] of Object.entries(e[sec] ?? {})) {
      if (!/^(\d+\.\d+\.\d+|workspace:\*)$/.test(spec.specifier)) out.push(`NON-EXACT specifier ${imp} ${sec} ${d} ${spec.specifier}`);
    }
  }
}
out.push(`settings: ${JSON.stringify(mainDoc.settings)}`);
out.push(`top-level keys: env=${Object.keys(envDoc)} main=${Object.keys(mainDoc)}`);
console.log(out.join("\n"));
