// minimumReleaseAgeExclude guard (T-022, D-051). The list exists only because 169 versions that main's npm lockfile
// already pins were younger than 14 days when the pnpm migration was made. It must not outlive them.

// The last day the list may be non-empty. From the day after, the check fails and the list must be removed.
export const EXCLUDE_LAST_VALID_DAY = "2026-12-31";

const EXACT_NAME_AT_VERSION = /^(?:@[^/\s@]+\/)?[^/\s@]+@\d+\.\d+\.\d+$/;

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
