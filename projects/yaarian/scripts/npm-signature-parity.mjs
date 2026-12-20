// Keeps npm's provenance-attestation check after the npm -> pnpm migration (T-022, D-026, design note section 3) and
// is the gating coverage path for registry signatures of the whole installed tree (F-T-022-407): `pnpm audit
// signatures` verifies only 951 of the 1039 installed name@version. This installs the SAME pnpm-lock.yaml into a hoisted
// (npm-shaped) copy and runs `npm audit signatures` there. Pass =
//   - no invalid or missing signature, and `npm audit` audited exactly the copies found in that tree;
//   - the SET of attested name@version equals the npm baseline on main minus react@19.3.1 (D-048);
//   - the copy counts equal the values recorded for this lockfile in this layout (EXPECTED), so a coverage drop fails;
//   - every installed name@version is a project entry of the lockfile (the SET, not only a count: F-T-022-502).
// After ANY dependency change the recorded numbers change with the lockfile: see "Updating the recorded parity numbers"
// in DEPENDENCIES.md (the failure output below prints the observed values to copy into EXPECTED).
// NOT claimed (F-T-022-406): the npm baseline counts 1350 / 1350 / 370 are copies in npm's layout. npm and pnpm place
// duplicate versions in a different number of directories, so those numbers cannot be reproduced from this lockfile
// (this script prints both layouts' evidence; see DEPENDENCIES.md). The decision on that is the human's.
// Usage (from projects/yaarian, after a warm frozen install):
//   PARITY_SCRATCH_PARENT=<absolute dir> node scripts/npm-signature-parity.mjs   (CI uses RUNNER_TEMP)
// The scratch tree is deleted only when CI=true; locally it is left for agent-scratch-clean (D-022, D-035).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { installedBuildProblems, resolvedAllowBuilds } from "./check-installed-builds.mjs";
import { lockEntriesByDocument } from "./verify-lock-signatures.mjs";

// `npm ci --ignore-scripts && npm audit signatures [--json --include-attestations]` on main, 2026-12-19, npm layout.
export const NPM_BASELINE = { auditedCopies: 1350, signatureCopies: 1350, attestedCopies: 370, attestedUniqueCount: 306 };
// The same lockfile installed by pnpm with nodeLinker hoisted. attestedUniqueCount is the baseline's 306 minus
// react@19.3.1: npm hoisted it at the root for react-dom's peer, pnpm keeps the apps' react 19.3.0 (D-048).
export const EXPECTED = {
  auditedCopies: 1120,
  signatureCopies: 1120,
  attestedCopies: 323,
  attestedUniqueCount: 305,
  attestedSha256: "9d2d83feb45a81b77fd6ad68000508a2da3702aca2aec4f6d391a133a127448c", // pragma: allowlist secret (public digest)
  installedDistinct: 1039,
};

/** @returns {string[]} problems; empty when the observed audit equals EXPECTED */
export function evaluateParity(observed) {
  const problems = [];
  if (observed.invalid > 0 || observed.missing > 0) problems.push(`npm audit reports ${observed.invalid} invalid and ${observed.missing} missing signatures`);
  for (const [key, label] of [["auditedCopies", "audited copies"], ["signatureCopies", "verified signature copies"], ["attestedCopies", "attested copies"], ["attestedUniqueCount", "attested name@version"], ["installedDistinct", "distinct installed name@version"]]) {
    if (observed[key] !== EXPECTED[key]) problems.push(`${label} is ${observed[key]}, expected ${EXPECTED[key]}`);
  }
  if (observed.attestedSha256 !== EXPECTED.attestedSha256) problems.push(`the attested set differs from the baseline minus react@19.3.1 (sha256 ${observed.attestedSha256}, expected ${EXPECTED.attestedSha256})`);
  return problems;
}

/** Installed name@version that the project lockfile document does not list (an install must never add a package). */
export function installedNotLocked(copies, projectEntries) {
  const locked = new Set(projectEntries.map(({ name, version }) => `${name}@${version}`));
  return [...new Set(copies)].filter((copy) => !locked.has(copy)).sort();
}

const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);

/** Every real (non-symlink) package copy under a hoisted node_modules tree, as name@version strings. */
export function installedCopies(nodeModules) {
  const copies = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith(".")) continue;
      const children = entry.startsWith("@") ? readdirSync(join(dir, entry)).map((child) => join(dir, entry, child)) : [join(dir, entry)];
      for (const packageDir of children) {
        if (lstatSync(packageDir).isSymbolicLink() || !existsSync(join(packageDir, "package.json"))) continue;
        const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
        copies.push(`${manifest.name}@${manifest.version}`);
        if (existsSync(join(packageDir, "node_modules"))) visit(join(packageDir, "node_modules"));
      }
    }
  };
  visit(nodeModules);
  return copies;
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { status: result.status, signal: result.signal, error: result.error, out: `${result.stdout}${result.stderr}`, stdout: result.stdout };
}

/**
 * Both `npm audit signatures` calls must exit 0 before ANY of their output is read (F-T-022-802): npm exits non-zero for
 * an invalid or missing signature, a registry failure or a crash, and counts printed by a failed audit prove nothing.
 * @param {{label: string, status?: number|null, signal?: string|null, error?: Error}[]} results
 * @returns {string[]} problems
 */
export function npmAuditProblems(results) {
  return results
    .filter(({ status, signal, error }) => status !== 0 || signal || error)
    .map(({ label, status, signal, error }) => {
      const why = error ? "it could not be started" : signal ? `it was killed by ${signal}` : `it exited with status ${status ?? "none"}`;
      return `npm ${label} did not succeed: ${why}`;
    });
}

/** Cleans up the scratch tree (CI only), prints the problems and exits 1 when there are any. */
function finishParity(scratch, problems) {
  if (process.env.CI === "true") rmSync(scratch, { recursive: true, force: true });
  else console.log(`scratch left in place for agent-scratch-clean: ${scratch}`);
  if (problems.length === 0) return;
  console.error(`parity FAILED:\n- ${problems.join("\n- ")}`);
  console.error("If the lockfile changed on purpose, re-derive EXPECTED from these observed values (DEPENDENCIES.md, \"Updating the recorded parity numbers\").");
  process.exit(1);
}

function main() {
  const source =fileURLToPath(new URL("..", import.meta.url));
  const parent = process.env.PARITY_SCRATCH_PARENT ?? process.env.RUNNER_TEMP;
  if (!parent) throw new Error("set PARITY_SCRATCH_PARENT to an absolute scratch directory (CI sets RUNNER_TEMP)");
  const scratch = mkdtempSync(join(parent, "sigtree-"));
  cpSync(source, scratch, { recursive: true, filter: (path) => !SKIPPED.has(path.split("/").pop()) });
  const workspaceFile = join(scratch, "pnpm-workspace.yaml");
  const workspace = readFileSync(workspaceFile, "utf8");
  if (!/^nodeLinker: isolated.*$/m.test(workspace)) throw new Error("pnpm-workspace.yaml has no `nodeLinker: isolated` line to switch");
  writeFileSync(workspaceFile, workspace.replace(/^nodeLinker: isolated.*$/m, "nodeLinker: hoisted"));
  const install = run("pnpm", ["install", "--frozen-lockfile", "--offline"], scratch);
  if (install.status !== 0) throw new Error(`hoisted install failed (status ${install.status ?? "none"})`);
  // F-T-022-801 (D-072): the same "no dependency script ran, every script-declaring package has a decision" check as
  // after the isolated install (scripts/check-installed-builds.mjs), now on this hoisted tree.
  const buildProblems = installedBuildProblems(`${scratch}/`, resolvedAllowBuilds(scratch));

  const copies = installedCopies(join(scratch, "node_modules"));
  const text = run("npm", ["audit", "signatures"], scratch);
  const json = run("npm", ["audit", "signatures", "--json", "--include-attestations"], scratch);
  const auditExit = npmAuditProblems([{ label: "audit signatures", ...text }, { label: "audit signatures --json", ...json }]);
  if (auditExit.length > 0 || buildProblems.length > 0) {
    finishParity(scratch, [...buildProblems, ...auditExit]);
  }
  const count = (pattern) => Number(pattern.exec(text.out)?.[1] ?? Number.NaN);
  const audit = JSON.parse(json.stdout);
  const attested = [...new Set(audit.verified.filter((pkg) => pkg.attestations?.provenance).map((pkg) => `${pkg.name}@${pkg.version}`))].sort();
  const observed = {
    auditedCopies: count(/audited (\d+) packages?/),
    signatureCopies: count(/(\d+) packages? (?:have|has) verified registry signatures/),
    attestedCopies: audit.verified.filter((pkg) => pkg.attestations?.provenance).length,
    attestedUniqueCount: attested.length,
    attestedSha256: createHash("sha256").update(`${attested.join("\n")}\n`).digest("hex"),
    installedDistinct: new Set(copies).size,
    invalid: audit.invalid.length,
    missing: audit.missing.length,
  };
  console.log(`observed (hoisted pnpm layout): ${JSON.stringify({ ...observed, installedCopies: copies.length })}`);
  console.log(`npm baseline (npm layout, main): ${JSON.stringify(NPM_BASELINE)}`);
  const problems = evaluateParity(observed);
  if (observed.auditedCopies !== copies.length) problems.push(`npm audited ${observed.auditedCopies} copies but the tree has ${copies.length}`);
  const documents = lockEntriesByDocument(readFileSync(join(source, "pnpm-lock.yaml"), "utf8"));
  const notLocked = installedNotLocked(copies, documents[documents.length - 1]);
  if (notLocked.length > 0) problems.push(`installed but not a project entry of pnpm-lock.yaml: ${notLocked.join(", ")}`);
  finishParity(scratch, problems);
  console.log(`parity OK: no invalid or missing signature, ${observed.auditedCopies} copies audited, ${observed.attestedUniqueCount} attested name@version equal to the npm baseline minus react@19.3.1`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    // Known failures carry a path-free message; anything else prints only its code (F-T-022-803).
    const known = /^(hoisted install failed|lockfile |set PARITY_SCRATCH_PARENT|pnpm-workspace\.yaml has no)/.test(error?.message ?? "");
    console.error(`parity FAILED:\n- ${known ? error.message : `unexpected error${typeof error?.code === "string" ? ` (${error.code})` : ""}`}`);
    process.exit(1);
  }
}
