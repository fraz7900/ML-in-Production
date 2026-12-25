// What may not be in the backend image (T-051 H1). Without an image tag it only proves its own rules.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const testFile = /(\.(test|spec)\.[cm]?[jt]sx?$)|\/(__tests__|tests?)(\/|$)/;
const testHelper = /\/(test-[^/]*|[^/]*(harness|fixtures)[^/]*|lock-sites[^/]*|seed\.js)$|(?<!\.d)\.ts$/; // the built type declarations (.d.ts) are not source

// Paths are those below /app. Test files of other people's packages are counted, not refused.
export function inspect(paths: readonly string[]) {
  const theirs = (path: string) => /\/node_modules\/(?!@yaarian\/)/.test(path);
  const refused = paths.filter((path) =>
    /\/(\.env[^/]*|[^/]*\.(env|pem|npmrc)|\.git)(\/|$)/.test(path)
    || /\/node_modules\/((tsx|typescript|vitest|vite|esbuild|@esbuild|postcss|lightningcss[^/]*|terser)(\/|$)|\.bin\/tsx$)/.test(path)
    || (!theirs(path) && (testFile.test(path) || testHelper.test(path))));
  return { refused, theirTestFiles: paths.filter((path) => theirs(path) && testFile.test(path)) };
}

// One deliberate fault for each rule, and what has to pass.
for (const bad of [
  "/app/.env", "/app/services/backend/.env.local", "/app/.env-production", "/app/production.env", "/app/server.pem",
  "/app/.npmrc", "/app/.git/config", "/app/node_modules/tsx/dist/cli.mjs", "/app/node_modules/.bin/tsx",
  "/app/node_modules/typescript/package.json", "/app/node_modules/vitest/package.json",
  "/app/node_modules/vite/package.json", "/app/node_modules/postcss/package.json",
  "/app/node_modules/lightningcss-linux-x64-gnu/package.json", "/app/node_modules/terser/package.json",
  "/app/node_modules/x/node_modules/esbuild/package.json", "/app/node_modules/@esbuild/linux-x64/bin/esbuild",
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

const image = process.argv[2];
if (image !== undefined) {
  const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  // One short-lived container without network, only to list the files. `--pull never`: a wrong tag downloads nothing.
  const name = `${process.env.YAARIAN_CONTAINER_PREFIX ?? "yaarian"}-files-${process.pid}`;
  const paths = docker("run", "--rm", "--pull", "never", "--name", name, "--network", "none", "--read-only",
    "--entrypoint", "find", image, "/app")
    .split("\n").filter(Boolean);
  for (const path of paths.filter((path) => !path.startsWith("/app/node_modules/"))) console.log(path);
  console.log("packages:", paths.filter((path) => /^\/app\/node_modules\/(@[^/]+\/)?[^/@.][^/]*$/.test(path))
    .map((path) => path.slice("/app/node_modules/".length)).join(" "));
  const { refused, theirTestFiles } = inspect(paths);
  console.log(`test files inside other packages: ${theirTestFiles.length}`);
  for (const path of theirTestFiles) console.log(`  ${path}`);
  console.log(`image size in bytes: ${docker("image", "inspect", "--format", "{{.Size}}", image).trim()}`);
  assert.deepEqual(refused, [], "files that may not be in the image");
  assert(paths.includes("/app/services/backend/dist/index.js"), "the server is not in the image");
  console.log("PASS the image holds no .env, .git, tsx, or test file or helper of our own");
}
