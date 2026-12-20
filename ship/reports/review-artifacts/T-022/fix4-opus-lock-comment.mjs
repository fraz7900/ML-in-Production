// T-022 fix-pass-4 Opus check (F-T-022-901): does a column-0 YAML comment inside a `packages:` section of
// pnpm-lock.yaml still drop lockfile entries from verify-lock-signatures.mjs? (F-T-022-804 was a trailing comment.)
// Usage (from projects/yaarian of the PR checkout at b05b464): node <this file>
// Offline: it only parses the committed lockfile in memory, with and without one inserted comment line.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const { lockEntriesByDocument, lockHeaderCount } = await import(pathToFileURL(`${root}/scripts/verify-lock-signatures.mjs`).href);
const text = readFileSync(`${root}/pnpm-lock.yaml`, "utf8");

function measure(label, lockText) {
  let parsed;
  try {
    parsed = lockEntriesByDocument(lockText).flat().length;
  } catch (error) {
    parsed = `throws: ${error.message}`;
  }
  const headers = lockHeaderCount(lockText);
  const hasFsevents = typeof parsed === "number" && lockEntriesByDocument(lockText).flat().some((e) => e.name === "fsevents");
  console.log(JSON.stringify({ case: label, parsed, headers, fseventsVerified: hasFsevents, wouldPass: typeof parsed === "number" && parsed === headers }));
}

measure("committed", text);
// A whole-line comment at column 0, directly before the fsevents@2.3.3 header (valid YAML; pnpm ignores comments).
const before = "\n  fsevents@2.3.3:\n";
if (!text.includes(before)) throw new Error("fsevents@2.3.3 header not found");
measure("column0-comment-before-fsevents", text.replace(before, "\n# reviewed\n  fsevents@2.3.3:\n"));
// The same comment two-space indented is refused (control).
measure("indented-comment-before-fsevents", text.replace(before, "\n  # reviewed\n  fsevents@2.3.3:\n"));
// The comment directly after `packages:` of the project document drops EVERY project entry.
const docs = text.split("\n---\n");
const last = docs.length - 1;
docs[last] = docs[last].replace(/^packages:\n/m, "packages:\n# reviewed\n");
measure("column0-comment-after-packages-header", docs.join("\n---\n"));
