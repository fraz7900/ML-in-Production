// T-024 mutation check: apply each mutant to the scratch copy of packages/shared/src/calls.ts,
// run the shared vitest suite, and restore the original. Usage: node mutants.mjs <yaarian-dir>
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = process.argv[2];
if (!root) throw new Error("usage: node mutants.mjs <yaarian-dir>");
const file = join(root, "packages/shared/src/calls.ts");
const original = readFileSync(file, "utf8");

const constant = "export const ROOM_TOKEN_TTL_SECONDS = 60;";
const field = "ttlSeconds: z.int().min(1).max(ROOM_TOKEN_TTL_SECONDS),";
const mutants = [
  ["M1 constant back to 600", constant, "export const ROOM_TOKEN_TTL_SECONDS = 600;"],
  ["M2 constant 61", constant, "export const ROOM_TOKEN_TTL_SECONDS = 61;"],
  ["M3 constant 59", constant, "export const ROOM_TOKEN_TTL_SECONDS = 59;"],
  ["M4 min 0", field, "ttlSeconds: z.int().min(0).max(ROOM_TOKEN_TTL_SECONDS),"],
  ["M5 max decoupled from constant (600)", field, "ttlSeconds: z.int().min(1).max(600),"],
  ["M6 drop int()", field, "ttlSeconds: z.number().min(1).max(ROOM_TOKEN_TTL_SECONDS),"],
  ["M7 exclusive max (lt 60)", field, "ttlSeconds: z.int().min(1).lt(ROOM_TOKEN_TTL_SECONDS),"],
  ["M8 no upper bound", field, "ttlSeconds: z.int().min(1),"],
];

const results = [];
try {
  for (const [name, from, to] of mutants) {
    if (!original.includes(from)) throw new Error(`anchor missing for ${name}`);
    writeFileSync(file, original.replace(from, to));
    const run = spawnSync("npx", ["vitest", "run", "--reporter=dot"], {
      cwd: join(root, "packages/shared"), encoding: "utf8", env: process.env,
    });
    const killed = run.status !== 0;
    const failing = (run.stdout + run.stderr).split("\n").filter((l) => /FAIL|×/.test(l)).slice(0, 4);
    results.push({ mutant: name, killed, failing });
  }
} finally {
  writeFileSync(file, original);
}
console.log(JSON.stringify(results, null, 2));
