// Runs the reviewer's saved reproductions that are self-contained (T-022 fix pass 4, D-096). The files are in
// scripts/review-repros/, committed unedited.
//   r2-astra-matrix.py  (F-T-022-402, 803): 45 guard cases against a pnpm that logs its launches; it fails if the guard
//                        loads any hook, spawns pnpm in a "static" case, leaks a path or a registry host, or does not exit 1.
//   r2-astra-parser.py  (F-T-022-804): an equal YAML document with a commented header must have the same coverage OR be
//                        explicitly rejected. D-096 chooses rejection (strict parsing), so the script itself ends in an
//                        error there and this test requires the parser's own "lockfile ... line N" message.
// Not run here, because they need a retained hoisted parity tree: r2-astra-hoisted.mjs (801) and r2-astra-parity-test.mjs
// (802); parity-hardening.test.mjs has in-process versions of both.
// Needs GUARD_PROBE_SCRATCH=<absolute dir> and python3; the matrix needs `pnpm` 11.29.0 on PATH.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { projectRoot } from "./guard-test-helpers.mjs";

const hasPyYaml = spawnSync("python3", ["-c", "import yaml"]).status === 0;

test("r2-astra-matrix.py: no hook is loaded or pnpm spawned in a static case, nothing leaks, every case exits 1", () => {
  assert.ok(process.env.GUARD_PROBE_SCRATCH, "set GUARD_PROBE_SCRATCH");
  const result = spawnSync("python3", ["scripts/review-repros/r2-astra-matrix.py"], { cwd: projectRoot, encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024 });
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 0, output.slice(-4000));
  assert.match(output, /failed \[\]/);
});

test("r2-astra-parser.py: a commented lockfile header is rejected, not silently dropped", { skip: !hasPyYaml && "PyYAML is not installed" }, () => {
  const result = spawnSync("python3", ["scripts/review-repros/r2-astra-parser.py"], { cwd: projectRoot, encoding: "utf8" });
  const output = `${result.stdout}${result.stderr}`;
  assert.notEqual(result.status, 0, "the commented header was accepted with a different coverage or without a rejection");
  assert.match(output, /lockfile[^\n]*line \d+/i, output.slice(-3000));
  assert.doesNotMatch(output, /omitted \['fsevents@2\.3\.3'\]/, "the entry was dropped");
});
