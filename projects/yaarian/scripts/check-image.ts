// What may not be in the backend image (T-051 H1). Without an image tag it only proves its own rules.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

type Entry = {
  link?: boolean; resolved?: string; dependencies?: object; optionalDependencies?: object;
  peerDependencies?: object; peerDependenciesMeta?: Record<string, { optional?: boolean }>;
};
const workspaces = ["services/backend", "packages/shared"];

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
    if (kept.has(path)) return;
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

const testFile = /(\.(test|spec)\.[cm]?[jt]sx?$)|\/(__tests__|tests?)(\/|$)/;
const testHelper = /\/(test-[^/]*|[^/]*(harness|fixtures)[^/]*|lock-sites[^/]*|seed\.js)$|(?<!\.d)\.ts$/; // the built type declarations (.d.ts) are not source

// Paths are those below /app. Test files of other people's packages are counted, not refused.
export function inspect(paths: readonly string[]) {
  const theirs = (path: string) => /\/node_modules\/(?!@yaarian\/)/.test(path);
  const refused = paths.filter((path) =>
    /\/(\.env[^/]*|[^/]*\.(env|pem|npmrc)|\.git)(\/|$)/.test(path)
    ||(!theirs(path) && (testFile.test(path) || testHelper.test(path))));
  return { refused, theirTestFiles: paths.filter((path) => theirs(path) && testFile.test(path)) };
}

// One deliberate fault for each rule, and what has to pass.
for (const bad of [
  "/app/.env", "/app/services/backend/.env.local", "/app/.env-production", "/app/production.env", "/app/server.pem",
  "/app/.npmrc", "/app/.git/config",
  "/app/services/backend/dist/app.test.js", "/app/services/backend/dist/app.spec.js",
  "/app/services/backend/dist/__tests__/app.js", "/app/services/backend/dist/tests/app.js",
  "/app/services/backend/dist/test-db.js", "/app/services/backend/dist/pair-lock-harness.js",
  "/app/services/backend/dist/join-fixtures.js", "/app/services/backend/dist/lock-sites.js",
  "/app/services/backend/dist/seed.js", "/app/packages/shared/src/index.ts",
]) assert.deepEqual(inspect([bad]).refused, [bad], `not refused: ${bad}`);
assert.deepEqual(inspect([
  "/app/services/backend/dist/index.js", "/app/services/backend/migrations/001_init.sql",
  "/app/packages/shared/dist/index.js", "/app/packages/shared/dist/index.d.ts", "/app/node_modules/pg/lib/index.js", "/app/node_modules/x/index.d.ts",
]), { refused: [], theirTestFiles: [] });
assert.deepEqual(inspect(["/app/node_modules/x/test/a.js"]), { refused: [], theirTestFiles: ["/app/node_modules/x/test/a.js"] });
console.log("PASS the content rules refuse each deliberate fault");

// A made-up lockfile: a dev tool and an optional peer are not needed, a nested version is.
const expected = runtimePackages({
  "services/backend": { dependencies: { a: "1", "@yaarian/shared": "*" } }, "packages/shared": {},
  "node_modules/@yaarian/shared": { link: true, resolved: "packages/shared" },
  "node_modules/a": { dependencies: { b: "2" }, peerDependencies: { c: "1" }, peerDependenciesMeta: { c: { optional: true } } },
  "node_modules/a/node_modules/b": {}, "node_modules/b": {}, "node_modules/c": {},
});
const right = ["a", "a/node_modules/b", "@yaarian/backend", "@yaarian/shared"].map((name) => `/app/node_modules/${name}`);
assert.deepEqual(compare(expected, right), { extra: [], missing: [] });
assert.deepEqual(compare(expected, [...right, "/app/node_modules/c"]), { extra: ["node_modules/c"], missing: [] });
assert.deepEqual(compare(expected, right.slice(1)), { extra: [], missing: ["node_modules/a"] });
console.log("PASS the package comparison names one too many and one missing");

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
  assert(paths.includes("/app/services/backend/dist/index.js"), "the server is not in the image");
  const lockfile = readFileSync(new URL("../package-lock.json", import.meta.url), "utf8");
  assert.deepEqual(compare(runtimePackages(JSON.parse(lockfile).packages), paths), { extra: [], missing: [] },
    "the packages in the image are not the runtime packages of the lockfile");
  console.log("PASS the image holds the runtime packages, and no .env, .git, or test file or helper of our own");
}
