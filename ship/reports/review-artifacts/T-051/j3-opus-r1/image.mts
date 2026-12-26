// Question 7 (F-T-051-336): the real scripts/check-image.ts against a stand-in for docker. Run with tsx from projects/yaarian.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, renameSync, appendFileSync } from "node:fs";

const { runtimePackages } = await import("../../../projects/yaarian/scripts/check-image.ts");
const standin = new URL("../standin/", import.meta.url).pathname;
const yaarian = new URL("../../../projects/yaarian/", import.meta.url).pathname;
const migrations = `${yaarian}services/backend/migrations`;
const lock = JSON.parse(readFileSync(`${yaarian}package-lock.json`, "utf8")).packages;
const needed = runtimePackages(lock) as string[];
writeFileSync(`${standin}needed.json`, JSON.stringify({ needed, versions: Object.fromEntries(needed.map((path) => [path, lock[path]?.version])) }));
chmodSync(`${standin}docker`, 0o755);
const made = (name: string, change: (dir: string) => void = () => undefined) => {
  const dir = `${standin}${name}`;
  mkdirSync(dir, { recursive: true });
  cpSync(migrations, dir, { recursive: true, force: true });
  change(dir);
  return name;
};
const git = (...args: string[]) => execFileSync("git", args, { cwd: yaarian, encoding: "utf8" }).trim();
const head = git("rev-parse", "HEAD");
const last = git("log", "-1", "--format=%H", "--diff-filter=A", "--", "services/backend/migrations");
const run = (title: string, folder: string, commit: string, ...more: string[]) => {
  const got = spawnSync(process.execPath, ["--import", "tsx", "scripts/check-image.ts", "stand-in:1", ...more],
    { cwd: yaarian, encoding: "utf8", env: { ...process.env, PATH: `${standin}:${process.env.PATH}`, STANDIN_CASE: folder, STANDIN_COMMIT: commit } });
  const why = [...got.stderr.matchAll(/^\+?\s+'([^']*(?:image|lockfile)[^']*)'/gm)].map(([, text]) => text);
  console.log(`${title} | exit ${got.status} | ${got.status ? (got.stderr.match(/(?:AssertionError|Error|fatal)[^\n]*/)?.[0] ?? "") : got.stdout.trim().split("\n").at(-1)} | ${[...new Set(why)].join("; ")}`);
};
const same = made("same");
run("as committed", same, head);
const names = ["001_core.sql"];
run("one missing", made("missing", (dir) => unlinkSync(`${dir}/${names[0]}`)), head);
run("one byte more", made("changed", (dir) => appendFileSync(`${dir}/${names[0]}`, "\n")), head);
run("one too many", made("extra", (dir) => writeFileSync(`${dir}/999_more.sql`, "SELECT 1;")), head);
run("one renamed", made("renamed", (dir) => renameSync(`${dir}/${names[0]}`, `${dir}/001_core2.sql`)), head);
run("a hidden file too many", made("hidden", (dir) => writeFileSync(`${dir}/.note`, "x")), head);
run("a folder too many", made("folder", (dir) => mkdirSync(`${dir}/sub`, { recursive: true })), head);
run("today's files, but the image names the commit before the last migration", same, git("rev-parse", `${last}~1`));
run("a commit this clone does not have", same, "0123456789".repeat(4));
run("commit unknown, not asked for", same, "unknown");
run("commit unknown, asked for", same, "unknown", "--allow-unknown-commit");
run("commit unknown, asked for, one missing", "missing", "unknown", "--allow-unknown-commit");
