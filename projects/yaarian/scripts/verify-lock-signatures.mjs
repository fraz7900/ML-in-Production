// Before any install (CI step; F-T-022-407, F-T-022-405): for EVERY entry of pnpm-lock.yaml (both documents)
//  - the registry's ECDSA signature over `name@version:integrity` is verified with the LOCKFILE integrity, so signature,
//    lockfile and installed bytes are tied for each version (`pnpm audit signatures` covers only 951 of 1039 installed
//    versions and cannot be the coverage path); and
//  - a package whose registry manifest declares a preinstall/install/postinstall script (or hasInstallScript) has an
//    explicit `allowBuilds: false` decision (a locked package with a script and no decision fails here, before install).
//  - pnpm-lock.yaml has no comment line at all (F-T-022-901), and the project entries it parses are exactly the packages
//    `pnpm ls --lockfile-only` lists, so the verified count equals the count pnpm itself reports.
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
const ENTRY = /^ {2}'?((?:@[^/\s'"]+\/)?[^@\s'"]+)@(\d[^\s'":]*)'?:$/;
const INTEGRITY = /^ {4}resolution: \{integrity: (sha512-[A-Za-z0-9+/=]+)\}$/;

/**
 * pnpm-lock.yaml is machine-written and carries no comment line anywhere (F-T-022-901, D-098). A comment line would end a
 * `packages:` section for the parsers below and hide the entries after it from the signature check and its own header count.
 */
export function assertNoLockComments(text) {
  const index = text.split("\n").findIndex((line) => /^\s*#/.test(line));
  if (index !== -1) throw new Error(`lockfile line ${index + 1}: a comment line is not allowed in pnpm-lock.yaml (it would hide entries from the signature check)`);
}

/** Every package of both lockfile documents as { name, version, integrity }. */
export function lockEntries(text) {
  return lockEntriesByDocument(text).flat();
}

/**
 * The packages of each `---`-separated lockfile document. pnpm 11 writes its own closure (`packageManagerDependencies`,
 * never installed into the project) as the first document and the project's packages as the last.
 */
export function lockEntriesByDocument(text) {
  // Strict (F-T-022-804, D-096): an entry is never dropped silently. Every two-space line of a `packages:` section must
  // be a plain package header and every header needs its integrity-only resolution line; anything else (a trailing
  // comment, other quoting, an extra field) throws with the line number, so coverage is 1154 of 1154 or the check fails.
  assertNoLockComments(text);
  const documents = [[]];
  let inPackages = false;
  let pending = null;
  const closePending = () => {
    if (pending) throw new Error(`lockfile line ${pending.line}: package header has no integrity-only resolution (cannot verify its signature)`);
  };
  text.split("\n").forEach((line, index) => {
    const lineNumber = index + 1;
    if (line === "---") {
      closePending();
      documents.push([]);
      inPackages = false;
      return;
    }
    if (/^\S/.test(line)) {
      closePending();
      inPackages = line === "packages:";
      return;
    }
    if (!inPackages) return;
    if (/^ {2}\S/.test(line)) {
      closePending();
      const header = ENTRY.exec(line);
      if (!header) throw new Error(`lockfile line ${lineNumber}: a packages line is not a plain package header (comment, quoting or spacing differs)`);
      pending = { name: header[1], version: header[2], line: lineNumber };
      return;
    }
    if (pending && /^ {4}resolution:/.test(line)) {
      const integrity = INTEGRITY.exec(line);
      if (!integrity) throw new Error(`lockfile line ${lineNumber}: resolution is not integrity-only`);
      documents[documents.length - 1].push({ name: pending.name, version: pending.version, integrity: integrity[1] });
      pending = null;
    }
  });
  closePending();
  return documents;
}

/** The number of package header lines of all `packages:` sections, counted without the entry parser. */
export function lockHeaderCount(text) {
  assertNoLockComments(text);
  let inPackages = false;
  let count = 0;
  for (const line of text.split("\n")) {
    if (line === "---") inPackages = false;
    else if (/^\S/.test(line)) inPackages = line === "packages:";
    else if (inPackages && /^ {2}\S/.test(line)) count += 1;
  }
  return count;
}

/**
 * name@version of every package in `pnpm ls --json` output, without the workspace links. An aliased dependency
 * (`string-width-cjs` for string-width) is counted under its real package name (`from`), as the lockfile lists it.
 */
export function pnpmListedPackages(listing) {
  const listed = new Set();
  const visit = (dependencies) => {
    for (const [name, dependency] of Object.entries(dependencies ?? {})) {
      if (typeof dependency.version === "string" && !dependency.version.startsWith("link:")) listed.add(`${dependency.from ?? name}@${dependency.version}`);
      visit(dependency.dependencies);
    }
  };
  for (const project of listing) for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) visit(project[section]);
  return listed;
}

/** The packages pnpm itself reads from pnpm-lock.yaml for every workspace project (no node_modules needed). */
export function pnpmLockedPackages(root) {
  const out = execFileSync("pnpm", ["ls", "-r", "--depth", "Infinity", "--lockfile-only", "--json"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return pnpmListedPackages(JSON.parse(out));
}

/** @returns {string|null} a problem, or null when the parsed project entries are exactly the packages pnpm lists */
export function checkEntryCountAgainstPnpm(entries, listed) {
  const parsed = new Set(entries.map(({ name, version }) => `${name}@${version}`));
  if (parsed.size === listed.size && [...parsed].every((entry) => listed.has(entry))) return null;
  const only = (from, other) => [...from].filter((entry) => !other.has(entry)).sort().slice(0, 5).join(", ");
  return `lockfile parser verified ${parsed.size} project packages but pnpm lists ${listed.size} (only parsed: ${only(parsed, listed) || "none"}; only pnpm: ${only(listed, parsed) || "none"})`;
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
      lastError = new Error(`registry answered HTTP ${response.status}`);
    } catch (error) {
      // No host or path in the message (F-T-022-803): only the kind of failure.
      lastError = new Error(`registry request failed (${error?.cause?.code ?? error?.name ?? "error"})`);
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
  const lockText = readFileSync(`${root}pnpm-lock.yaml`, "utf8");
  const documents = lockEntriesByDocument(lockText);
  const entries = documents.flat();
  const headers = lockHeaderCount(lockText);
  if (entries.length !== headers) throw new Error(`lockfile has ${headers} package headers but ${entries.length} parsed entries: coverage must be complete`);
  // pnpm runs here only after the guard has passed (CI order); its own count must equal the verified project entries.
  const mismatch = checkEntryCountAgainstPnpm(documents[documents.length - 1], pnpmLockedPackages(root));
  if (mismatch) throw new Error(mismatch);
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
  console.log(`lockfile signature check passed: ${entries.length} of ${headers} entries verified against the lockfile integrity; every script-declaring package has a denied-build decision`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    // Messages built here carry no path or host; anything else prints only its code (F-T-022-803).
    const known = /^(lockfile |registry )/.test(error?.message ?? "");
    console.error(`lockfile signature check FAILED:\n- ${known ? error.message : `unexpected error${typeof error?.code === "string" ? ` (${error.code})` : ""}`}`);
    process.exit(1);
  });
}
