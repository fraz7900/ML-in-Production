// Proves a pnpm-lock.yaml resolves exactly what an npm package-lock.json resolved (T-022, D-026).
// Usage: node scripts/lockfile-diff.mjs --npm <package-lock.json> --pnpm <pnpm-lock.yaml>
// Exit 1 if any name@version, integrity, direct dependency or workspace link differs. No dependencies.
// pnpm's own packages (the closure of `packageManagerDependencies`) are listed separately, not compared.
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { npm: { type: "string" }, pnpm: { type: "string" } } });
if (!values.npm || !values.pnpm) {
  console.error("usage: lockfile-diff.mjs --npm <package-lock.json> --pnpm <pnpm-lock.yaml>");
  process.exit(2);
}
const DEP_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"];
const unquote = (text) => text.replace(/^['"]|['"]$/g, "");

function readNpm(file) {
  const { packages } = JSON.parse(readFileSync(file, "utf8"));
  const resolved = new Map();
  const links = new Set();
  for (const [key, entry] of Object.entries(packages)) {
    if (key === "" || !key.includes("node_modules/")) continue;
    if (entry.link) { links.add(`${key.replace(/^.*node_modules\//, "")}->${entry.resolved}`); continue; }
    const name = entry.name ?? key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
    resolved.set(`${name}@${entry.version}`, entry.integrity);
  }
  const direct = new Map();
  for (const [workspace, manifest] of Object.entries(packages).filter(([k]) => !k.includes("node_modules/"))) {
    if (manifest.link) continue;
    const importer = workspace === "" ? "." : workspace;
    const deps = new Map();
    for (const name of DEP_SECTIONS.flatMap((s) => Object.keys(manifest[s] ?? {}))) {
      const entry = packages[`${workspace}/node_modules/${name}`.replace(/^\//, "")] ?? packages[`node_modules/${name}`];
      deps.set(name, entry.link ? `link:${entry.resolved}` : `${entry.name ?? name}@${entry.version}`);
    }
    direct.set(importer, deps);
  }
  const hoisted = new Map();
  for (const [key, entry] of Object.entries(packages)) {
    if (/^node_modules\/(?:@[^/]+\/)?[^/]+$/.test(key)) {
      const name = key.slice("node_modules/".length);
      hoisted.set(name, entry.link ? `link:${entry.resolved}` : `${entry.name ?? name}@${entry.version}`);
    }
  }
  return { resolved, direct, links, hoisted };
}

function readPnpm(file) {
  const resolved = new Map();
  const direct = new Map();
  const selfRoots = [];
  const edges = new Map();
  let top = "", importer = "", section = "", dep = "", snapshot = "";
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (/^\S/.test(line)) { top = line.replace(/:.*$/, ""); continue; }
    const indent = line.length - line.trimStart().length;
    const text = line.trim();
    if (top === "packages" && indent === 2 && text.endsWith(":")) { dep = unquote(text.slice(0, -1)); continue; }
    if (top === "packages" && indent === 4 && text.startsWith("resolution:")) {
      resolved.set(dep, /integrity: (sha512-[^,}\s]+)/.exec(text)?.[1]);
    }
    if (top === "snapshots") {
      if (indent === 2) { snapshot = unquote(text.slice(0, -1)).replace(/\(.*$/, ""); edges.set(snapshot, []); }
      else if (indent === 6) edges.get(snapshot)?.push(`${unquote(text.split(":")[0])}@${unquote(text.slice(text.indexOf(":") + 1).trim()).replace(/\(.*$/, "")}`);
      continue;
    }
    if (top !== "importers") continue;
    if (indent === 2) { importer = unquote(text.slice(0, -1)); direct.set(importer, new Map()); }
    else if (indent === 4) section = text.slice(0, -1);
    else if (indent === 6 && section === "packageManagerDependencies") dep = unquote(text.slice(0, -1));
    else if (indent === 8 && section === "packageManagerDependencies" && text.startsWith("version:")) selfRoots.push(`${dep}@${text.slice(8).trim()}`);
    else if (indent === 6 && DEP_SECTIONS.includes(section)) dep = unquote(text.slice(0, -1));
    else if (indent === 8 && DEP_SECTIONS.includes(section) && text.startsWith("version:")) {
      const version = unquote(text.slice(8).trim()).replace(/\(.*$/, "");
      const aliased = version.includes("@") && !version.startsWith("link:");
      direct.get(importer).set(dep, aliased ? version : version.startsWith("link:") ? version : `${dep}@${version}`);
    }
  }
  const self = new Set(selfRoots);
  for (const id of self) for (const child of edges.get(id) ?? []) self.add(child);
  return { resolved, direct, self };
}

const npm = readNpm(values.npm);
const pnpm = readPnpm(values.pnpm);
// The only accepted difference (human, D-048, 2026-12-19): npm hoisted a root `react@19.3.1` for the peer-only `react-dom`;
// pnpm resolves that peer to the workspace's own `react@19.3.0`. It is reported, never ignored, and exact: any other
// only-in-npm entry still fails. See DEPENDENCIES.md "Documented deviation".
const DOCUMENTED_DEVIATIONS = new Map([["react@19.3.1", { replacement: "react@19.3.0", decision: "D-048" }]]);
const deviations = [];
const rootDeclarations = [];
const diff = { "only-in-npm": [], "only-in-pnpm": [], "integrity-mismatch": [], "direct-mismatch": [], "link-mismatch": [] };
for (const [id, integrity] of npm.resolved) {
  if (!pnpm.resolved.has(id)) (DOCUMENTED_DEVIATIONS.has(id) && pnpm.resolved.has(DOCUMENTED_DEVIATIONS.get(id).replacement) ? deviations : diff["only-in-npm"]).push(id);
  else if (pnpm.resolved.get(id) !== integrity) diff["integrity-mismatch"].push(id);
}
const pnpmSelf = [...pnpm.resolved.keys()].filter((id) => pnpm.self.has(id) && !npm.resolved.has(id));
for (const id of pnpm.resolved.keys()) if (!npm.resolved.has(id) && !pnpm.self.has(id)) diff["only-in-pnpm"].push(id);

const pnpmLinks = new Set();
for (const importer of new Set([...npm.direct.keys(), ...pnpm.direct.keys()])) {
  const want = npm.direct.get(importer) ?? new Map();
  const got = pnpm.direct.get(importer) ?? new Map();
  for (const name of new Set([...want.keys(), ...got.keys()])) {
    const rawGot = got.get(name);
    const normalisedGot = rawGot?.startsWith("link:") ? `link:${posix.normalize(posix.join(importer, rawGot.slice(5)))}` : rawGot;
    if (normalisedGot?.startsWith("link:")) pnpmLinks.add(`${name}->${normalisedGot.slice(5)}`);
    if (normalisedGot === want.get(name)) continue;
    // Isolated installs need the root scripts' imports declared at the root; npm resolved them by hoisting. Accepted only
    // when the declaration resolves to exactly the version npm hoisted to the root.
    if (importer === "." && want.get(name) === undefined && normalisedGot === npm.hoisted.get(name)) rootDeclarations.push(`${name} ${normalisedGot}`);
    else diff["direct-mismatch"].push(`${importer}: ${name} npm=${want.get(name)} pnpm=${normalisedGot}`);
  }
}
// npm links every workspace into the root node_modules; only links some importer declares are real edges.
const declaredLinks = new Set([...npm.direct.values()].flatMap((deps) => [...deps.keys()]));
for (const link of npm.links) {
  if (declaredLinks.has(link.split("->")[0]) && !pnpmLinks.has(link)) diff["link-mismatch"].push(`npm-only ${link}`);
}
for (const link of pnpmLinks) if (!npm.links.has(link)) diff["link-mismatch"].push(`pnpm-only ${link}`);

console.log(`npm: ${npm.resolved.size} name@version; pnpm: ${pnpm.resolved.size - pnpmSelf.length} (+${pnpmSelf.length} only for pnpm itself, e.g. ${pnpmSelf.slice(0, 3).join(", ")})`);
console.log(`documented-deviation: ${deviations.length}`);
for (const id of deviations) console.log(`  ${id} -> ${DOCUMENTED_DEVIATIONS.get(id).replacement} (${DOCUMENTED_DEVIATIONS.get(id).decision})`);
console.log(`root-declarations (same version npm hoisted): ${rootDeclarations.length}`);
for (const item of rootDeclarations) console.log(`  ${item}`);
let failed = false;
for (const [kind, items] of Object.entries(diff)) {
  console.log(`${kind}: ${items.length}`);
  for (const item of items) console.log(`  ${item}`);
  failed ||= items.length > 0;
}
process.exit(failed ? 1 : 0);
