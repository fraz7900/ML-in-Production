// F-T-022-407: `pnpm audit signatures` verified 951 of 1039 installed versions. scripts/verify-lock-signatures.mjs
// verifies the registry ECDSA signature of EVERY pnpm-lock.yaml entry against the LOCKFILE integrity, so the
// signature, the lockfile and the installed bytes are tied for each version. Run with:
// node --test scripts/verify-lock-signatures.test.mjs
import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { declaresBuildScript, lockEntries, lockEntriesByDocument, verifyEntry } from "./verify-lock-signatures.mjs";

test("a manifest with hasInstallScript or a lifecycle script declares a build; one without does not", () => {
  assert.equal(declaresBuildScript({ hasInstallScript: true }), true);
  assert.equal(declaresBuildScript({ scripts: { postinstall: "node install.js" } }), true);
  assert.equal(declaresBuildScript({ scripts: { test: "vitest", prepare: "tsc" } }), false);
  assert.equal(declaresBuildScript({}), false);
});

test("lockEntriesByDocument keeps pnpm's own closure (first document) apart from the project's packages", () => {
  const text = "packages:\n\n  pnpm@11.29.0:\n    resolution: {integrity: sha512-A}\n\n---\npackages:\n\n  zod@4.6.7:\n    resolution: {integrity: sha512-B}\n";
  assert.deepEqual(lockEntriesByDocument(text).map((entries) => entries.map(({ name }) => name)), [["pnpm"], ["zod"]]);
});

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const KEY_ID = "SHA256:test-key";
const KEYS = [{ keyid: KEY_ID, key: publicKey.export({ type: "spki", format: "der" }).toString("base64") }];
const INTEGRITY = "sha512-AAAA";

function signed(name, version, integrity, keyid = KEY_ID) {
  const sig = createSign("SHA256").update(`${name}@${version}:${integrity}`).sign(privateKey, "base64");
  return { signatures: [{ keyid, sig }] };
}

test("a signature over name@version:integrity from a registry key verifies", () => {
  assert.equal(verifyEntry({ name: "zod", version: "4.6.7", integrity: INTEGRITY, ...signed("zod", "4.6.7", INTEGRITY) }, KEYS), null);
});

test("the LOCKFILE integrity is what is verified: a tampered lockfile integrity fails", () => {
  const entry = { name: "zod", version: "4.6.7", integrity: "sha512-BBBB", ...signed("zod", "4.6.7", INTEGRITY) };
  assert.match(verifyEntry(entry, KEYS), /invalid registry signature/);
});

test("a package with no signature fails", () => {
  assert.match(verifyEntry({ name: "zod", version: "4.6.7", integrity: INTEGRITY, signatures: [] }, KEYS), /no registry signature/);
});

test("a signature from an unknown key fails", () => {
  const entry = { name: "zod", version: "4.6.7", integrity: INTEGRITY, ...signed("zod", "4.6.7", INTEGRITY, "SHA256:other") };
  assert.match(verifyEntry(entry, KEYS), /unknown key/);
});

test("lockEntries reads name, version and integrity from both documents of pnpm-lock.yaml", () => {
  const text = [
    "lockfileVersion: '9.0'",
    "packages:",
    "",
    "  pnpm@11.29.0:",
    "    resolution: {integrity: sha512-TOOL}",
    "",
    "---",
    "lockfileVersion: '9.0'",
    "packages:",
    "",
    "  '@babel/core@7.29.20':",
    "    resolution: {integrity: sha512-BABEL}",
    "",
    "  zod@4.6.7:",
    "    resolution: {integrity: sha512-ZOD}",
    "",
    "snapshots:",
    "",
    "  zod@4.6.7: {}",
  ].join("\n");
  assert.deepEqual(lockEntries(text), [
    { name: "pnpm", version: "11.29.0", integrity: "sha512-TOOL" },
    { name: "@babel/core", version: "7.29.20", integrity: "sha512-BABEL" },
    { name: "zod", version: "4.6.7", integrity: "sha512-ZOD" },
  ]);
});
