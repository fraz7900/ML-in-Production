// Independent reviewer check (T-022 round 1, Opus): parse pnpm-lock.yaml with a real YAML parser and compare
// (1) every name@version + integrity, (2) every dependency edge parent@version -> dep@version, against npm's
// package-lock.json resolved with Node's lookup algorithm. Usage: node verify-lock.mjs <js-yaml dir> <npm lock> <pnpm lock>
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const [yamlDir, npmFile, pnpmFile] = process.argv.slice(2);
const yaml = createRequire(import.meta.url)(yamlDir);
const npm = JSON.parse(readFileSync(npmFile, "utf8")).packages;
const docs = yaml.loadAll(readFileSync(pnpmFile, "utf8")).filter(Boolean);
const lock = docs[docs.length - 1];
console.log(`documents: ${docs.length}; env doc packages: ${docs.length > 1 ? Object.keys(docs[0].packages ?? {}).join(" ") : "-"}`);

const nameOf = (key, entry) => entry.name ?? key.slice(key.lastIndexOf("node_modules/") + 13);
const npmIds = new Map();
for (const [key, entry] of Object.entries(npm)) {
  if (!key.includes("node_modules/") || entry.link) continue;
  npmIds.set(`${nameOf(key, entry)}@${entry.version}`, entry.integrity);
}
function resolveNpm(fromKey, dep) {
  let base = fromKey;
  for (;;) {
    const candidate = `${base ? `${base}/` : ""}node_modules/${dep}`;
    if (npm[candidate]) return npm[candidate].link ? `link:${npm[candidate].resolved}` : `${dep}@${npm[candidate].version}`;
    if (!base) return undefined;
    const cut = base.lastIndexOf("/node_modules/");
    base = cut >= 0 ? base.slice(0, cut) : base.startsWith("node_modules/") ? "" : "";
  }
}
const npmEdges = new Map();
for (const [key, entry] of Object.entries(npm)) {
  if (!key.includes("node_modules/") || entry.link) continue;
  const id = `${nameOf(key, entry)}@${entry.version}`;
  const set = npmEdges.get(id) ?? new Set();
  for (const dep of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies, ...entry.peerDependencies })) {
    const got = resolveNpm(key, dep);
    if (got) set.add(got);
  }
  npmEdges.set(id, set);
}

const strip = (v) => String(v).replace(/\(.*$/, "");
const pnpmIds = new Map(Object.entries(lock.packages ?? {}).map(([k, v]) => [k, v.resolution?.integrity]));
const pnpmEdges = new Map();
for (const [key, snap] of Object.entries(lock.snapshots ?? {})) {
  const id = strip(key);
  const set = pnpmEdges.get(id) ?? new Set();
  for (const [dep, ver] of Object.entries({ ...snap?.dependencies, ...snap?.optionalDependencies })) {
    const v = strip(ver);
    set.add(v.startsWith("link:") ? v : v.includes("@") && !/^\d/.test(v) ? v : `${dep}@${v}`);
  }
  pnpmEdges.set(id, set);
}
const out = { idsOnlyNpm: [], idsOnlyPnpm: [], integrity: [], edgeDiffs: [], nonRegistry: [] };
for (const [id, integ] of npmIds) {
  if (!pnpmIds.has(id)) out.idsOnlyNpm.push(id);
  else if (pnpmIds.get(id) !== integ) out.integrity.push(id);
}
for (const id of pnpmIds.keys()) if (!npmIds.has(id)) out.idsOnlyPnpm.push(id);
for (const [id, pkg] of Object.entries(lock.packages ?? {})) {
  const r = pkg.resolution ?? {};
  if (Object.keys(r).join() !== "integrity") out.nonRegistry.push(`${id} ${JSON.stringify(r)}`);
}
for (const [id, want] of npmEdges) {
  const got = pnpmEdges.get(id);
  if (!got) continue;
  const missing = [...want].filter((e) => !got.has(e));
  const extra = [...got].filter((e) => !want.has(e));
  if (missing.length || extra.length) out.edgeDiffs.push(`${id}: npm-only [${missing}] pnpm-only [${extra}]`);
}
console.log(`npm ids ${npmIds.size}, pnpm packages ${pnpmIds.size}, pnpm snapshots ${Object.keys(lock.snapshots ?? {}).length}`);
console.log(`top-level keys: ${Object.keys(lock).join(", ")}; lockfileVersion ${lock.lockfileVersion}`);
for (const [k, v] of Object.entries(out)) console.log(`${k}: ${v.length}\n  ${v.join("\n  ")}`);
