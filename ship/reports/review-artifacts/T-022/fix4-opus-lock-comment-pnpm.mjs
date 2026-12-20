// T-022 fix-pass-4 Opus check (F-T-022-901), part 2: the column-0 comment route end to end.
// The fsevents@2.3.3 block is moved to the end of the project `packages:` section and preceded by a column-0 YAML
// comment. Then: (a) verify-lock-signatures.mjs's parser and its header cross-check agree on 1153 (fsevents silently
// unverified), (b) the guard still passes, (c) pnpm 11.29.0 accepts the lockfile for a frozen offline install.
// Usage (from projects/yaarian at b05b464, pinned pnpm first on PATH): SCRATCH=<abs dir> node <this file>
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const parent = process.env.SCRATCH;
if (!parent) throw new Error("set SCRATCH");
const text = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");
const block = /\n {2}fsevents@2\.3\.3:\n(?: {4}.*\n)+/.exec(text)[0];
const without = text.replace(block, "\n");
const snapshotsAt = without.lastIndexOf("\nsnapshots:\n");
const mutated = `${without.slice(0, snapshotsAt)}\n# reviewed${block}${without.slice(snapshotsAt)}`;

const dir = mkdtempSync(join(parent, "lock-comment-"));
cpSync(root, dir, { recursive: true, filter: (p) => !["node_modules", "data"].includes(p.split("/").pop()) });
writeFileSync(join(dir, "pnpm-lock.yaml"), mutated);

const { lockEntriesByDocument, lockHeaderCount } = await import(pathToFileURL(join(dir, "scripts/verify-lock-signatures.mjs")).href);
const entries = lockEntriesByDocument(mutated).flat();
console.log(JSON.stringify({
  parsed: entries.length, headers: lockHeaderCount(mutated), fseventsVerified: entries.some((e) => e.name === "fsevents"),
}));
const guard = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: dir, encoding: "utf8" });
console.log(JSON.stringify({ guardExit: guard.status, guardOut: (guard.stdout + guard.stderr).trim().split("\n")[0] }));
const install = spawnSync("pnpm", ["install", "--frozen-lockfile", "--offline"], { cwd: dir, encoding: "utf8" });
const tail = (install.stdout + install.stderr).trim().split("\n").filter((l) => /ERR_PNPM|Done|packages|frozen/i.test(l)).slice(-3);
console.log(JSON.stringify({ pnpmFrozenOfflineInstallExit: install.status, tail: tail.map((l) => l.split(parent).join("<SCRATCH>")) }));
