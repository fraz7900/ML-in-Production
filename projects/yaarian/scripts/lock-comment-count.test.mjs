// F-T-022-901 (D-098): pnpm-lock.yaml may contain no comment line at all, and the entries the signature check verifies
// must be the entries pnpm itself lists. Run with: node --test scripts/lock-comment-count.test.mjs
// (pnpm 11.29.0 on PATH for the live case; it reads only the committed lockfile and needs no network.)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkEntryCountAgainstPnpm,
  lockEntriesByDocument,
  lockHeaderCount,
  pnpmListedPackages,
  pnpmLockedPackages,
} from "./verify-lock-signatures.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const lockText = readFileSync(`${root}pnpm-lock.yaml`, "utf8");
const projectEntries = () => lockEntriesByDocument(lockText).at(-1);

const FSEVENTS = "\n  fsevents@2.3.3:\n";
const projectHeader = (text) => {
  const documents = text.split("\n---\n");
  const last = documents.length - 1;
  documents[last] = documents[last].replace(/^packages:\n/m, "packages:\n# reviewed\n");
  return documents.join("\n---\n");
};
const COMMENTED = {
  "column-0 comment before a header": lockText.replace(FSEVENTS, "\n# reviewed\n  fsevents@2.3.3:\n"),
  "indented comment before a header": lockText.replace(FSEVENTS, "\n  # reviewed\n  fsevents@2.3.3:\n"),
  "column-0 comment directly after packages:": projectHeader(lockText),
  "comment at the top of the file": `# generated\n${lockText}`,
  "comment at the end of the file": `${lockText}# end\n`,
  "comment inside the snapshots section": lockText.replace(/^snapshots:\n/m, "snapshots:\n# reviewed\n"),
  "comment inside the importers section": lockText.replace(/^importers:\n/m, "importers:\n# reviewed\n"),
  "deeply indented comment": lockText.replace(FSEVENTS, "\n      # reviewed\n  fsevents@2.3.3:\n"),
};

test("the committed lockfile has no comment line", () => {
  assert.doesNotMatch(lockText, /^\s*#/m);
});

for (const [name, text] of Object.entries(COMMENTED)) {
  test(`F-T-022-901: ${name} makes the entry parser fail with a line number`, () => {
    assert.ok(text !== lockText, "the mutation did not apply");
    assert.throws(() => lockEntriesByDocument(text), /^Error: lockfile line \d+: .*comment/);
  });
  test(`F-T-022-901: ${name} makes the header count fail with a line number`, () => {
    assert.throws(() => lockHeaderCount(text), /^Error: lockfile line \d+: .*comment/);
  });
}

test("a '#' inside a line is not a comment line (integrity values and names never start a line with it)", () => {
  assert.doesNotThrow(() => lockEntriesByDocument("packages:\n\n  zod@4.6.7:\n    resolution: {integrity: sha512-B#C}\n"));
});

test("pnpmListedPackages: aliased dependencies count under their real package name, workspace links are skipped", () => {
  const listing = [
    {
      name: "root",
      dependencies: {
        "@yaarian/shared": { from: "@yaarian/shared", version: "link:packages/shared" },
        "string-width-cjs": { from: "string-width", version: "4.2.3", dependencies: { "emoji-regex": { from: "emoji-regex", version: "8.0.0" } } },
        "string-width": { from: "string-width", version: "5.1.2", dependencies: { "emoji-regex": { from: "emoji-regex", version: "8.0.0" } } },
      },
      devDependencies: { zod: { from: "zod", version: "4.6.7" } },
      optionalDependencies: { fsevents: { from: "fsevents", version: "2.3.3" } },
    },
  ];
  assert.deepEqual([...pnpmListedPackages(listing)].sort(), ["emoji-regex@8.0.0", "fsevents@2.3.3", "string-width@4.2.3", "string-width@5.1.2", "zod@4.6.7"]);
});

test("checkEntryCountAgainstPnpm: equal sets pass; a dropped or an extra entry reports both counts", () => {
  const entries = [{ name: "zod", version: "4.6.7" }, { name: "pg", version: "8.23.1" }];
  assert.equal(checkEntryCountAgainstPnpm(entries, new Set(["zod@4.6.7", "pg@8.23.1"])), null);
  assert.match(checkEntryCountAgainstPnpm(entries.slice(1), new Set(["zod@4.6.7", "pg@8.23.1"])), /^lockfile parser verified 1 .* pnpm lists 2 .*zod@4\.6\.7/);
  assert.match(checkEntryCountAgainstPnpm(entries, new Set(["zod@4.6.7"])), /^lockfile parser verified 2 .* pnpm lists 1 .*pg@8\.23\.1/);
});

test("live: the project entries the signature check verifies are exactly the packages pnpm lists from the lockfile", () => {
  const listed = pnpmLockedPackages(root);
  assert.ok(listed.size > 1000, `pnpm listed ${listed.size}`);
  assert.equal(checkEntryCountAgainstPnpm(projectEntries(), listed), null);
});
