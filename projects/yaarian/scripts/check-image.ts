// What may not be in the backend image (T-051 H1). Without an image tag it only proves its own rules.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

type Entry = {
  link?: boolean; resolved?: string; dependencies?: object; optionalDependencies?: object;
  peerDependencies?: object; peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  version?: string; optional?: boolean; os?: string[]; cpu?: string[]; libc?: string[];
};
const workspaces = ["services/backend", "packages/shared"];

// What the image runs on. npm leaves out an optional package that is made for something else (F-T-051-171).
const platform = { os: "linux", cpu: "x64", libc: "glibc" } as const;
// npm's rule: a list of what fits, or of what does not ("!x").
const fits = (list: readonly string[] | undefined, value: string): boolean =>
  !list || (!list.includes(`!${value}`) && (list.every((entry) => entry.startsWith("!")) || list.includes(value)));
const elsewhere = ({ optional, os, cpu, libc }: Entry): boolean =>
  optional === true && !(fits(os, platform.os) && fits(cpu, platform.cpu) && fits(libc, platform.libc));

// The package folders that package-lock.json says the server and shared need at run time (F-T-051-154).
export function runtimePackages(lock: Readonly<Record<string, Entry>>): string[] {
  const kept = new Set<string>();
  const find = (from: string, name: string): string | undefined => {
    for (let at = from; ; at = at.slice(0, Math.max(0, at.lastIndexOf("/node_modules/")))) {
      const path = `${at && `${at}/`}node_modules/${name}`;
      if (lock[path]) return lock[path].link ? lock[path].resolved : path;
      if (!at) return undefined;
    }
  };
  const keep = (path: string): void => {
    if (kept.has(path) || elsewhere(lock[path]!)) return;
    kept.add(path);
    const { dependencies, optionalDependencies, peerDependencies, peerDependenciesMeta } = lock[path]!;
    const peers = Object.keys(peerDependencies ?? {}).filter((name) => !peerDependenciesMeta?.[name]?.optional);
    for (const name of [...Object.keys({ ...dependencies, ...optionalDependencies }), ...peers]) {
      const found = find(path, name);
      if (found !== undefined) keep(found);
      else assert(name in (optionalDependencies ?? {}), `not in the lockfile: ${name}`);
    }
  };
  workspaces.forEach(keep);
  // Each of our two is reached through its link.
  return [...[...kept].filter((path) => path.includes("node_modules/")), "node_modules/@yaarian/backend", "node_modules/@yaarian/shared"]
    .filter((path, index, all) => all.indexOf(path) === index);
}

const packageFolder = /^\/app\/((?:(?:services\/backend|packages\/shared)\/)?node_modules\/(?:@[^/]+\/)?[^@./][^/]*(?:\/node_modules\/(?:@[^/]+\/)?[^@./][^/]*)*)$/;
export function compare(expected: readonly string[], paths: readonly string[]) {
  const installed = paths.flatMap((path) => packageFolder.exec(path)?.[1] ?? []);
  return {
    extra: installed.filter((path) => !expected.includes(path)),
    missing: expected.filter((path) => !installed.includes(path)),
  };
}

// The names of folders say nothing about what is in them (F-T-051-172). `found` holds the version that each folder's
// package.json says. Our own two have none in the lockfile.
export function wrongVersions(lock: Readonly<Record<string, Entry>>, expected: readonly string[],
  found: Readonly<Record<string, string | undefined>>): string[] {
  return expected.flatMap((path) => {
    const version = lock[path]?.version;
    return version === undefined || found[path] === version ? []
      : [`${path}: ${found[path] ?? "none"} in the image, ${version} in the lockfile`];
  });
}

// The server applies the migrations it finds and allows gaps, so a lost or changed file would pass unseen at the start
// (F-T-051-336). Each side is a hash by file name; `expected` is the image's commit.
export function wrongMigrations(expected: Readonly<Record<string, string>>, found: Readonly<Record<string, string>>): string[] {
  return [...new Set([...Object.keys(expected), ...Object.keys(found)])].sort().flatMap((name) => {
    if (expected[name] === found[name]) return [];
    return [`${name}: ${found[name] === undefined ? "missing from" : expected[name] === undefined ? "only in" : "differs in"} the image`];
  });
}

const sha256 = (content: Buffer): string => createHash("sha256").update(content).digest("hex");
const MIGRATIONS = "services/backend/migrations";

// From git where the image names its commit, else from the checkout (--allow-unknown-commit).
function committedMigrations(commit: string): Record<string, string> {
  const root = fileURLToPath(new URL("..", import.meta.url));
  if (commit === "unknown") {
    return Object.fromEntries(readdirSync(join(root, MIGRATIONS)).map((name) => [name, sha256(readFileSync(join(root, MIGRATIONS, name)))]));
  }
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, maxBuffer: 16 * 1024 * 1024 });
  return Object.fromEntries(git("ls-tree", "--name-only", commit, `${MIGRATIONS}/`).toString().split("\n").filter(Boolean)
    .map((path) => [basename(path), sha256(git("show", `${commit}:./${path}`))]));
}

const testFile =/(\.(test|spec)\.[cm]?[jt]sx?$)|\/(__tests__|tests?)(\/|$)/;
const testHelper = /\/(test-[^/]*|[^/]*(harness|fixtures)[^/]*|lock-sites[^/]*|seed\.js)$|(?<!\.d)\.ts$/; // the built type declarations (.d.ts) are not source

// Paths are those below /app. Test files of other people's packages are counted, not refused.
export function inspect(paths: readonly string[]) {
  const theirs = (path: string) => /\/node_modules\/(?!@yaarian\/)/.test(path);
  const refused = paths.filter((path) =>
    /\/(\.env[^/]*|[^/]*\.(env|pem|npmrc)|\.git)(\/|$)/.test(path)
    // The app's workspace, and the shortcuts to tools: the build removes both.
    || /^\/app\/apps(\/|$)|\/node_modules\/\.bin(\/|$)/.test(path)
    ||(!theirs(path) && (testFile.test(path) || testHelper.test(path))));
  return { refused, theirTestFiles: paths.filter((path) => theirs(path) && testFile.test(path)) };
}

// What the image is started as, each as its source file (F-T-051-181). A new command goes here and into the "files" of
// services/backend/tsconfig.build.json; named in one place only, this check is red.
export const ENTRIES = ["src/index.ts", "src/staff/main.ts", "src/staff/waiting.ts", "src/safety/erase/main.ts"];
export const missingEntries = (entries: readonly string[], paths: readonly string[]): string[] => entries
  .map((entry) => `/app/services/backend/${entry.replace(/^src\//, "dist/").replace(/\.ts$/, ".js")}`)
  .filter((file) => !paths.includes(file));

// The commit the image says it is built from (F-T-051-182): in its label and in what the server is told.
export function commitProblem(label: string, told: string, allowUnknown: boolean): string | undefined {
  if (label !== told) return `the label says ${label || "nothing"}, the server is told ${told || "nothing"}`;
  if (/^[0-9a-f]{40}$/.test(label) || (allowUnknown && label === "unknown")) return undefined;
  return "the image does not say its commit: build it with --build-arg GIT_COMMIT";
}

const built = JSON.parse(readFileSync(new URL("../services/backend/tsconfig.build.json", import.meta.url), "utf8"));
assert.deepEqual(built.files, ENTRIES, "the build's entries and the entries named here differ");
// A stand-in for a command still to come.
assert.deepEqual(missingEntries(["src/index.ts", "src/staff/stand-in.ts"], ["/app/services/backend/dist/index.js"]),
  ["/app/services/backend/dist/staff/stand-in.js"]);
assert.deepEqual(missingEntries(["src/index.ts"], ["/app/services/backend/dist/index.js"]), []);
console.log("PASS a missing entry is named");

const commit = "0123456789".repeat(4);
assert.equal(commitProblem(commit, commit, false), undefined);
assert.equal(commitProblem("unknown", "unknown", true), undefined);
for (const [label, told] of [["unknown", "unknown"], ["", ""], ["abc", "abc"], [commit, "unknown"]] as const) {
  assert.notEqual(commitProblem(label, told, false), undefined, `not refused: ${label}, ${told}`);
}
console.log("PASS an image without its commit is refused unless asked for");

// One deliberate fault for each rule, and what has to pass.
for (const bad of [
  "/app/.env", "/app/services/backend/.env.local", "/app/.env-production", "/app/production.env", "/app/server.pem",
  "/app/.npmrc", "/app/.git/config",
  "/app/services/backend/dist/app.test.js", "/app/services/backend/dist/app.spec.js",
  "/app/services/backend/dist/__tests__/app.js", "/app/services/backend/dist/tests/app.js",
  "/app/services/backend/dist/test-db.js", "/app/services/backend/dist/pair-lock-harness.js",
  "/app/services/backend/dist/join-fixtures.js", "/app/services/backend/dist/lock-sites.js",
  "/app/services/backend/dist/seed.js", "/app/packages/shared/src/index.ts",
  "/app/apps", "/app/apps/mobile/node_modules/x", "/app/node_modules/.bin", "/app/node_modules/x/node_modules/.bin/tsx",
]) assert.deepEqual(inspect([bad]).refused, [bad], `not refused: ${bad}`);
assert.deepEqual(inspect([
  "/app/services/backend/dist/index.js", "/app/services/backend/migrations/001_init.sql",
  "/app/packages/shared/dist/index.js", "/app/packages/shared/dist/index.d.ts", "/app/node_modules/pg/lib/index.js", "/app/node_modules/x/index.d.ts",
]), { refused: [], theirTestFiles: [] });
assert.deepEqual(inspect(["/app/node_modules/x/test/a.js"]), { refused: [], theirTestFiles: ["/app/node_modules/x/test/a.js"] });
console.log("PASS the content rules refuse each deliberate fault");

// A made-up lockfile: a dev tool, an optional peer and another platform's package are not needed; a nested version, a
// needed peer, an optional dependency and what shared alone needs are.
const made = {
  "services/backend": { dependencies: { a: "1", "@yaarian/shared": "*" } }, "packages/shared": { dependencies: { s: "1" } },
  "node_modules/@yaarian/shared": { link: true, resolved: "packages/shared" },
  "node_modules/a": { version: "1.0.0", dependencies: { b: "2" }, optionalDependencies: { o: "1", mac: "1", arm: "1", musl: "1" },
    peerDependencies: { c: "1", p: "1" }, peerDependenciesMeta: { c: { optional: true } } },
  "node_modules/a/node_modules/b": { version: "2.0.0" }, "node_modules/b": {}, "node_modules/c": {},
  "node_modules/o": { optional: true, os: ["!win32"] }, "node_modules/p": {}, "node_modules/s": {},
  "node_modules/mac": { optional: true, os: ["darwin"] }, "node_modules/arm": { optional: true, cpu: ["arm64"] },
  "node_modules/musl": { optional: true, libc: ["musl"] },
};
const expected = runtimePackages(made);
const right = ["a", "a/node_modules/b", "o", "p", "s", "@yaarian/backend", "@yaarian/shared"]
  .map((name) => `/app/node_modules/${name}`);
assert.deepEqual(compare(expected, right), { extra: [], missing: [] });
assert.deepEqual(compare(expected, [...right, "/app/node_modules/c"]), { extra: ["node_modules/c"], missing: [] });
assert.deepEqual(compare(expected, [...right, "/app/services/backend/node_modules/c"]),
  { extra: ["services/backend/node_modules/c"], missing: [] });
assert.deepEqual(compare(expected, right.slice(1)), { extra: [], missing: ["node_modules/a"] });
console.log("PASS the package comparison names one too many and one missing");

const versions = { "node_modules/a": "1.0.0", "node_modules/a/node_modules/b": "2.0.0" };
assert.deepEqual(wrongVersions(made, expected, versions), []);
assert.deepEqual(wrongVersions(made, expected, { ...versions, "node_modules/a": "0.9.0" }),
  ["node_modules/a: 0.9.0 in the image, 1.0.0 in the lockfile"]);
assert.deepEqual(wrongVersions(made, expected, { "node_modules/a": "1.0.0" }),
  ["node_modules/a/node_modules/b: none in the image, 2.0.0 in the lockfile"]);
console.log("PASS the version comparison names another version and an empty folder");

assert.deepEqual(wrongMigrations({ "1.sql": "a", "2.sql": "b" }, { "1.sql": "a", "2.sql": "b" }), []);
assert.deepEqual(wrongMigrations({ "1.sql": "a", "2.sql": "b" }, { "2.sql": "c", "3.sql": "d" }),
  ["1.sql: missing from the image", "2.sql: differs in the image", "3.sql: only in the image"]);
// The checkout and its own last commit, where nothing is being changed, read the same: the two ways to read agree.
assert(Object.keys(committedMigrations("unknown")).length > 30);
assert.deepEqual(wrongMigrations(committedMigrations("HEAD"), committedMigrations("unknown")), []);
// Shared comparison taking the image's revision label and its actual migration hashes (F-T-051-462).
function imageMigrationsProblem(label: string, applied: Record<string, string>): string[] {
  return wrongMigrations(committedMigrations(label), applied);
}

// F-T-051-415, 462: an older commit (resolved to its full 40-char revision) must be read from git, not the checkout.
const olderCommit = "5973c66e";
let fullOlderCommit: string | undefined;
try {
  fullOlderCommit = execFileSync("git", ["rev-parse", `${olderCommit}^{commit}`],
    { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8" }).trim();
} catch {
  // Shallow clones may not have the older commit.
}
if (fullOlderCommit !== undefined) {
  assert.equal(fullOlderCommit.length, 40);
  assert(imageMigrationsProblem(fullOlderCommit, committedMigrations("unknown"))
    .includes("038_account_erasures.sql: only in the image"));
}
console.log("PASS the migration comparison names a missing, a changed and an added file");

const image = process.argv[2];
if (image !== undefined) {
  const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  // One short-lived container without network, only to list the files. `--pull never`: a wrong tag downloads nothing.
  const name = `${process.env.YAARIAN_CONTAINER_PREFIX ?? "yaarian"}-files-${process.pid}`;
  const paths = docker("run", "--rm", "--pull", "never", "--name", name, "--network", "none", "--read-only",
    "--entrypoint", "find", image, "/app")
    .split("\n").filter(Boolean);
  for (const path of paths.filter((path) => !path.startsWith("/app/node_modules/"))) console.log(path);
  console.log("packages:", paths.flatMap((path) => packageFolder.exec(path)?.[1] ?? []).join(" "));
  const { refused, theirTestFiles } = inspect(paths);
  console.log(`test files inside other packages: ${theirTestFiles.length}`);
  for (const path of theirTestFiles) console.log(`  ${path}`);
  console.log(`image size in bytes: ${docker("image", "inspect", "--format", "{{.Size}}", image).trim()}`);
  assert.deepEqual(refused, [], "files that may not be in the image");
  assert.deepEqual(missingEntries(ENTRIES, paths), [], "an entry is not in the image");
  const inspected = JSON.parse(docker("image", "inspect", "--format", "{{json .Config}}", image)) as
    { Labels?: Record<string, string>; Env?: string[] };
  const label = inspected.Labels?.["org.opencontainers.image.revision"] ?? "";
  const told = inspected.Env?.find((entry) => entry.startsWith("YAARIAN_COMMIT="))?.slice("YAARIAN_COMMIT=".length) ?? "";
  console.log(`built from commit: ${label || "not said"}`);
  assert.equal(commitProblem(label, told, process.argv.includes("--allow-unknown-commit")), undefined);
  const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8")).packages;
  const needed = runtimePackages(lock);
  assert.deepEqual(compare(needed, paths), { extra: [], missing: [] },
    "the packages in the image are not the runtime packages of the lockfile");
  // A second container of the same kind, to read the versions.
  const read = `const found = {}; for (const path of process.argv.slice(1)) {
    try { found[path] = require("/app/" + path + "/package.json").version; } catch {} } console.log(JSON.stringify(found));`;
  const found = JSON.parse(docker("run", "--rm", "--pull", "never", "--name", `${name}-versions`, "--network", "none",
    "--read-only", "--entrypoint", "node", image, "-e", read, ...needed));
  assert.deepEqual(wrongVersions(lock, needed, found), [], "the image holds another version than the lockfile");
  const hashes = `const fs = require("node:fs"), dir = "/app/${MIGRATIONS}"; console.log(JSON.stringify(Object.fromEntries(
    fs.readdirSync(dir).map((name) => [name, require("node:crypto").createHash("sha256").update(fs.readFileSync(dir + "/" + name)).digest("hex")]))));`;
  const applied = JSON.parse(docker("run", "--rm", "--pull", "never", "--name", `${name}-migrations`, "--network", "none",
    "--read-only", "--entrypoint", "node", image, "-e", hashes));
  assert.deepEqual(imageMigrationsProblem(label, applied), [], "the image holds other migrations than its commit");
  console.log("PASS the image holds the runtime packages in the lockfile's versions, the migrations of its commit, and nothing that may not be in it");
}
