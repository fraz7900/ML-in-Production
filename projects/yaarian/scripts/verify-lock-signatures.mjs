// Before any install (CI step; F-T-022-407, F-T-022-405): for EVERY entry of pnpm-lock.yaml (both documents)
//  - the registry's ECDSA signature over `name@version:integrity` is verified with the LOCKFILE integrity, so signature,
//    lockfile and installed bytes are tied for each version (`pnpm audit signatures` covers only 951 of 1039 installed
//    versions and cannot be the coverage path); and
//  - a package whose registry manifest declares a preinstall/install/postinstall script (or hasInstallScript) has an
//    explicit `allowBuilds: false` decision (a locked package with a script and no decision fails here, before install).
// Usage (from projects/yaarian): node scripts/verify-lock-signatures.mjs
// Keys come from https://registry.npmjs.org/-/npm/v1/keys. A key's `expires` is not enforced here (an old key remains
// valid for versions it signed); `pnpm audit signatures` and the npm parity step run next to this and do enforce it.
import { createPublicKey, createVerify } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const REGISTRY = "https://registry.npmjs.org";
const LIFECYCLE = ["preinstall", "install", "postinstall"];
const CONCURRENCY = 24;
const ATTEMPTS = 3;
const ENTRY = /^ {2}'?((?:@[^/\s']+\/)?[^@\s']+)@(\d[^\s':]*)'?:$/;
const INTEGRITY = /^ {4}resolution: \{integrity: (sha512-[A-Za-z0-9+/=]+)\}$/;

/** Every package of both lockfile documents as { name, version, integrity }. */
export function lockEntries(text) {
  return lockEntriesByDocument(text).flat();
}

/**
 * The packages of each `---`-separated lockfile document. pnpm 11 writes its own closure (`packageManagerDependencies`,
 * never installed into the project) as the first document and the project's packages as the last.
 */
export function lockEntriesByDocument(text) {
  const documents = [[]];
  let inPackages = false;
  let pending = null;
  for (const line of text.split("\n")) {
    if (line === "---") {
      documents.push([]);
      inPackages = false;
      pending = null;
      continue;
    }
    const entries = documents[documents.length - 1];
    if (/^\S/.test(line)) {
      inPackages = line === "packages:";
      pending = null;
      continue;
    }
    if (!inPackages) continue;
    const header = ENTRY.exec(line);
    if (header) {
      pending = { name: header[1], version: header[2] };
      continue;
    }
    const integrity = pending && INTEGRITY.exec(line);
    if (integrity) {
      entries.push({ ...pending, integrity: integrity[1] });
      pending = null;
    }
  }
  return documents;
}

/** @returns {string|null} a problem, or null when a registry key signed name@version:integrity */
export function verifyEntry({ name, version, integrity, signatures }, keys) {
  if (!signatures || signatures.length === 0) return `${name}@${version} has no registry signature`;
  const payload = `${name}@${version}:${integrity}`;
  let sawKnownKey = false;
  for (const { keyid, sig } of signatures) {
    const key = keys.find((candidate) => candidate.keyid === keyid);
    if (!key) continue;
    sawKnownKey = true;
    const publicKey = createPublicKey({ key: Buffer.from(key.key, "base64"), format: "der", type: "spki" });
    if (createVerify("SHA256").update(payload).verify(publicKey, sig, "base64")) return null;
  }
  return sawKnownKey ? `${name}@${version} has an invalid registry signature for the lockfile integrity ${integrity}` : `${name}@${version} is signed by an unknown key`;
}

export function declaresBuildScript(manifest) {
  return manifest.hasInstallScript === true || LIFECYCLE.some((key) => manifest.scripts?.[key]);
}

async function getJson(url) {
  let lastError;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { accept: "application/json" } });
      if (response.ok) return await response.json();
      lastError = new Error(`HTTP ${response.status} for ${url}`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

async function mapLimited(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]);
      }
    }),
  );
  return results;
}

async function main() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const documents = lockEntriesByDocument(readFileSync(`${root}pnpm-lock.yaml`, "utf8"));
  const entries = documents.flat();
  const projectPackages = new Set(documents[documents.length - 1].map(({ name, version }) => `${name}@${version}`));
  const out = execFileSync("pnpm", ["config", "get", "allowBuilds", "--json"], { cwd: root, encoding: "utf8" }).trim();
  const allowBuilds = out === "" ? {} : JSON.parse(out);
  const { keys } = await getJson(`${REGISTRY}/-/npm/v1/keys`);
  const problems = [];
  await mapLimited(entries, CONCURRENCY, async (entry) => {
    try {
      const manifest = await getJson(`${REGISTRY}/${entry.name.replace("/", "%2f")}/${entry.version}`);
      const problem = verifyEntry({ ...entry, signatures: manifest.dist?.signatures }, keys);
      if (problem) problems.push(problem);
      if (projectPackages.has(`${entry.name}@${entry.version}`) && declaresBuildScript(manifest) && allowBuilds[entry.name] !== false) {
        problems.push(`${entry.name}@${entry.version} declares a lifecycle script and has no allowBuilds: false decision`);
      }
    } catch (error) {
      problems.push(`${entry.name}@${entry.version}: ${error.message}`);
    }
  });
  if (problems.length > 0) {
    console.error(`lockfile signature check FAILED:\n- ${problems.sort().join("\n- ")}`);
    process.exit(1);
  }
  console.log(`lockfile signature check passed: ${entries.length} entries verified against the lockfile integrity; every script-declaring package has a denied-build decision`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
