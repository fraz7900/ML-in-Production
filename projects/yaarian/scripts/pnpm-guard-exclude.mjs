// minimumReleaseAgeExclude guard (T-022, D-051). The list exists only because 169 versions that main's npm lockfile
// already pins were younger than 14 days when the pnpm migration was made. It must not outlive them, and it must not
// grow: lockfile membership is not approval (F-T-022-403).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** An error whose message is safe to print as it is: no path, host or stack (F-T-022-803). */
export class GuardError extends Error {}

// The last day the list may be non-empty. From the day after, the check fails and the list must be removed.
export const EXCLUDE_LAST_VALID_DAY = "2026-12-31";

// The human-approved set: D-045 (101 versions, 02-pnpm-import.txt) plus D-048 (68 versions,
// 12-experiment-extra-68-young-versions.txt), confirmed by D-051. Kept sorted in scripts/approved-release-age-exclude.txt,
// outside pnpm-workspace.yaml, with its digest pinned here. Adding an entry needs a new human decision that changes
// both the list and this digest; removing an entry from pnpm-workspace.yaml needs no change.
export const APPROVED_EXCLUDES_SHA256 = "a13d0e463fbdbf251bf4a88f6382b3304c03228717256a6733e4e12c29aa1ac3"; // pragma: allowlist secret (a public digest)
const APPROVED_FILE = new URL("./approved-release-age-exclude.txt", import.meta.url);

const EXACT_NAME_AT_VERSION = /^(?:@[^/\s@]+\/)?[^/\s@]+@\d+\.\d+\.\d+$/;

export function sha256OfLines(lines) {
  return createHash("sha256").update(`${lines.join("\n")}\n`).digest("hex");
}

/** The committed approved list. Throws if the file was edited without updating the pinned digest. */
export function loadApprovedExcludes() {
  const lines = readFileSync(fileURLToPath(APPROVED_FILE), "utf8").split("\n").filter(Boolean);
  const digest = sha256OfLines(lines);
  if (digest !== APPROVED_EXCLUDES_SHA256) {
    throw new GuardError(`scripts/approved-release-age-exclude.txt sha256 is ${digest}, expected ${APPROVED_EXCLUDES_SHA256}: a change to the approved age exceptions needs a human decision`);
  }
  return lines;
}

/** Entries must be a duplicate-free subset of the approved list. */
export function checkApprovedExcludes(entries, approved) {
  const approvedSet = new Set(approved);
  const problems = [];
  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry)) problems.push(`minimumReleaseAgeExclude has a duplicate entry ${entry}`);
    seen.add(entry);
    if (!approvedSet.has(entry)) problems.push(`minimumReleaseAgeExclude entry ${entry} is not in the approved set (D-045, D-048, D-051)`);
  }
  return problems;
}

/**
 * @param {readonly string[]} entries minimumReleaseAgeExclude as pnpm resolves it
 * @param {ReadonlySet<string>} lockEntries every name@version in pnpm-lock.yaml
 * @param {string} today an ISO date (YYYY-MM-DD), injected so a test can set a fake date
 * @returns {string[]} problems; empty when the list is acceptable
 */
export function checkExcludeList(entries, lockEntries, today) {
  if (entries.length === 0) return [];
  const problems = [];
  if (today > EXCLUDE_LAST_VALID_DAY) {
    problems.push(
      `minimumReleaseAgeExclude has ${entries.length} entries but ${today} is after ${EXCLUDE_LAST_VALID_DAY}: ` +
        "the versions are mature, remove the list from pnpm-workspace.yaml (D-051)",
    );
  }
  for (const entry of entries) {
    if (!EXACT_NAME_AT_VERSION.test(entry)) {
      problems.push(`minimumReleaseAgeExclude entry ${entry} is not an exact name@version`);
    } else if (!lockEntries.has(entry)) {
      problems.push(`minimumReleaseAgeExclude entry ${entry} is not in pnpm-lock.yaml`);
    }
  }
  return problems;
}
