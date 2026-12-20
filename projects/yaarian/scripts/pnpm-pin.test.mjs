// F-T-022-404: CI must run exactly the pnpm tarball whose sha512 is committed in package.json `packageManager`.
// pnpm/action-setup strips the digest (`.split("+")[0]`) and self-updates by version, so CI installs the pinned
// tarball itself (scripts/install-pinned-pnpm.mjs). Run with: node --test scripts/pnpm-pin.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkTarball, parsePackageManager, tarballUrl } from "./install-pinned-pnpm.mjs";

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const BYTES = Buffer.from("not really a tarball");
const HEX = createHash("sha512").update(BYTES).digest("hex");

test("parsePackageManager splits the version and the sha512 hex", () => {
  assert.deepEqual(parsePackageManager(`pnpm@11.29.0+sha512.${HEX}`), { version: "11.29.0", sha512Hex: HEX });
});

test("parsePackageManager rejects a pin without a sha512, another manager, or a range", () => {
  assert.throws(() => parsePackageManager("pnpm@11.29.0"), /sha512/);
  assert.throws(() => parsePackageManager(`npm@11.19.0+sha512.${HEX}`), /pnpm/);
  assert.throws(() => parsePackageManager(`pnpm@^11.29.0+sha512.${HEX}`), /exact/);
});

test("checkTarball accepts the bytes whose sha512 is pinned and rejects any other bytes", () => {
  const pin = parsePackageManager(`pnpm@11.29.0+sha512.${HEX}`);
  assert.deepEqual(checkTarball(BYTES, pin), []);
  const problems = checkTarball(Buffer.from("tampered"), pin);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /sha512/);
});

test("the tarball comes from the public npm registry", () => {
  assert.equal(tarballUrl("11.29.0"), "https://registry.npmjs.org/pnpm/-/pnpm-11.29.0.tgz");
});

test("the committed packageManager pin has the sha512 of the registry integrity in pnpm-lock.yaml", () => {
  const { version, sha512Hex } = parsePackageManager(JSON.parse(read("../package.json")).packageManager);
  const lock = read("../pnpm-lock.yaml");
  const integrity = lock.match(new RegExp(`^ {2}pnpm@${version.replaceAll(".", "\\.")}:\\n {4}resolution: \\{integrity: sha512-([^}]+)\\}`, "m"));
  assert.ok(integrity, "pnpm-lock.yaml has no integrity for the pinned pnpm");
  assert.equal(Buffer.from(integrity[1], "base64").toString("hex"), sha512Hex);
});

test("the workflow installs the pinned pnpm itself, before anything runs pnpm, and does not use pnpm/action-setup", () => {
  const workflow = read("../../../.github/workflows/yaarian.yml");
  assert.doesNotMatch(workflow, /pnpm\/action-setup/);
  const install = workflow.indexOf("node scripts/install-pinned-pnpm.mjs");
  assert.ok(install > 0, "workflow has no install-pinned-pnpm step");
  for (const later of ["setup-node", "check-pnpm-guards.mjs", "pnpm install"]) {
    assert.ok(workflow.indexOf(later) > install, `${later} must come after install-pinned-pnpm`);
  }
});

test("no workflow step runs pnpm in the project before the guard (F-T-022-501: no setup-node pnpm cache)", () => {
  const workflow = read("../../../.github/workflows/yaarian.yml");
  const code = workflow.replace(/^\s*#.*$/gm, "");
  assert.doesNotMatch(code, /cache:\s*pnpm/, "setup-node `cache: pnpm` runs `pnpm store path` before the guard");
  const guard = code.indexOf("node scripts/check-pnpm-guards.mjs");
  assert.ok(guard > 0, "workflow has no guard step");
  assert.doesNotMatch(code.slice(0, guard), /\bpnpm (?!--version)(?!store path)\w/, "a pnpm command runs before the guard");
});
