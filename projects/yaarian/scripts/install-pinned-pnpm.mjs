// Installs the pnpm that package.json `packageManager` pins, after checking the registry archive against the committed
// sha512 (T-022 fix pass 1, F-T-022-404). pnpm/action-setup strips the digest and self-updates by version, so CI does
// this itself: download the archive, compare its sha512, install THAT archive with npm (no scripts, no registry lookup)
// and put it first on the PATH. Usage (from projects/yaarian): node scripts/install-pinned-pnpm.mjs
// Env: PNPM_INSTALL_DIR (default $RUNNER_TEMP/pinned-pnpm); GITHUB_PATH (CI) receives the bin directory. Locally an
// agent sets PNPM_INSTALL_DIR to <worktree>/data/pinned-pnpm and puts <dir>/node_modules/.bin on its PATH.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PIN_PATTERN = /^([a-z]+)@([^+]+)(?:\+sha512\.([0-9a-f]+))?$/;
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;

export function parsePackageManager(value) {
  const match = PIN_PATTERN.exec(value ?? "");
  if (!match) throw new Error(`packageManager ${JSON.stringify(value)} is not name@version+sha512.hex`);
  const [, manager, version, hex] = match;
  if (manager !== "pnpm") throw new Error(`packageManager must pin pnpm, found ${manager}`);
  if (!EXACT_VERSION.test(version)) throw new Error(`packageManager must pin an exact pnpm version, found ${version}`);
  if (!hex || hex.length !== 128) throw new Error("packageManager must carry the archive's sha512 (pnpm@X.Y.Z+sha512.<128 hex>)");
  return { version, sha512Hex: hex };
}

export function tarballUrl(version) {
  return `https://registry.npmjs.org/pnpm/-/pnpm-${version}.tgz`;
}

/** @returns {string[]} problems; empty when the bytes are the pinned archive */
export function checkTarball(bytes, pin) {
  const actual = createHash("sha512").update(bytes).digest("hex");
  return actual === pin.sha512Hex ? [] : [`pnpm@${pin.version} archive sha512 is ${actual}, the committed pin is ${pin.sha512Hex}`];
}

async function main() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const pin = parsePackageManager(JSON.parse(readFileSync(`${root}package.json`, "utf8")).packageManager);
  const parent = process.env.PNPM_INSTALL_DIR ?? (process.env.RUNNER_TEMP ? join(process.env.RUNNER_TEMP, "pinned-pnpm") : undefined);
  if (!parent) throw new Error("set PNPM_INSTALL_DIR (or RUNNER_TEMP in CI) to an absolute directory");
  const response = await fetch(tarballUrl(pin.version));
  if (!response.ok) throw new Error(`download of ${tarballUrl(pin.version)} failed: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const problems = checkTarball(bytes, pin);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  mkdirSync(parent, { recursive: true });
  const archive = join(parent, `pnpm-${pin.version}.tgz`);
  writeFileSync(archive, bytes);
  execFileSync("npm", ["install", "--prefix", parent, "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", archive], { stdio: "inherit" });
  const bin = join(parent, "node_modules", ".bin");
  // F-T-022-805: this is the one pnpm call before the guard. It MUST run in `parent`, outside the project: pnpm reads a
  // project's config from the working directory upward, and even `pnpm --version` loads a configured pnpmfile when it
  // runs inside a project (pnpm-guard-pins.test.mjs shows both: loaded inside, not loaded outside).
  const reported = execFileSync(join(bin, "pnpm"), ["--version"], { encoding: "utf8", cwd: parent }).trim();
  if (reported !== pin.version) throw new Error(`installed pnpm reports ${reported}, expected ${pin.version}`);
  if (process.env.GITHUB_PATH) appendFileSync(process.env.GITHUB_PATH, `${bin}\n`);
  console.log(`pnpm ${reported} installed from the archive with the pinned sha512 into ${bin}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
