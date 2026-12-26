// Runs scripts/check-image.ts (types stripped, not changed on disk) with a stand-in for docker, plus planted faults.
// node img.mjs            runs every case in its own process
// node img.mjs <case> <fault>
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "../../projects/yaarian");
const real = join(app, "scripts/check-image.ts");
const git = (...args) => execFileSync("git", args, { cwd: app, maxBuffer: 16 * 1024 * 1024 });
const HEAD = git("rev-parse", "HEAD").toString().trim();
const OLD = git("rev-parse", "5973c66e^{commit}").toString().trim();
const dir = "services/backend/migrations";
const hashes = (commit) => Object.fromEntries(git("ls-tree", "--name-only", commit, `${dir}/`).toString().split("\n")
  .filter(Boolean).map((path) => [basename(path), createHash("sha256").update(git("show", `${commit}:./${path}`)).digest("hex")]));

const FAULTS = {
  none: [],
  alwaysCheckout: [["if (commit === \"unknown\") {", "if (true) {"]],
  checkoutFor40: [["if (commit === \"unknown\") {", "if (commit === \"unknown\" || commit.length === 40) {"]],
  realUsesUnknown: [["imageMigrationsProblem(label, applied)", "imageMigrationsProblem(\"unknown\", applied)"]],
  realUsesHead: [["imageMigrationsProblem(label, applied)", "imageMigrationsProblem(\"HEAD\", applied)"]],
  sharedIgnoresLabel: [["wrongMigrations(committedMigrations(label), applied)", "wrongMigrations(committedMigrations(\"unknown\"), applied)"]],
  realChecksNothing: [["assert.deepEqual(imageMigrationsProblem(label, applied), [],", "assert.deepEqual([], [],"]],
};
// label and migrations of the stand-in image, and what has to come out
const CASES = {
  self: { expect: "pass" },
  sameHead: { label: HEAD, applied: HEAD, expect: "pass" },
  sameOld: { label: OLD, applied: OLD, expect: "pass" },
  oldLabelNewFiles: { label: OLD, applied: HEAD, expect: "fail" },
  newLabelOldFiles: { label: HEAD, applied: OLD, expect: "fail" },
};

const [, , name, fault] = process.argv;
if (name === undefined) {
  for (const f of Object.keys(FAULTS)) {
    const line = Object.entries(CASES).map(([c, { expect }]) => {
      const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), c, f], { encoding: "utf8" });
      const got = r.status === 0 ? "pass" : "fail";
      const why = r.status === 0 ? "" : ` (${(/AssertionError[^\n]*\n?/.exec(r.stderr)?.[0] ?? r.stderr.slice(0, 200)).trim()})`;
      return `  ${c}: ${got}${got === expect ? "" : "  <-- not as the unchanged check"}${why}`;
    });
    console.log(`${f}\n${line.join("\n")}`);
  }
} else {
  let source = readFileSync(real, "utf8");
  for (const [from, to] of FAULTS[fault]) {
    if (source.split(from).length !== 2) throw new Error(`fault does not fit once: ${from}`);
    source = source.replace(from, () => to);
  }
  source = stripTypeScriptTypes(source, { mode: "transform" })
    .replaceAll("import.meta.url", JSON.stringify(pathToFileURL(real).href))
    .replace("execFileSync(\"docker\", args,", "globalThis.standIn(args,");
  mkdirSync(join(here, "img"), { recursive: true });
  const file = join(here, "img", `${name}-${fault}.mjs`);
  writeFileSync(file, source);
  const { label, applied } = CASES[name];
  process.argv = [process.argv[0], real];
  if (label !== undefined) {
    // The lists that the stand-in gives come from the check's own functions: only labels and migrations are tried here.
    const lib = await import(`${pathToFileURL(file).href}?self`);
    const lock = JSON.parse(readFileSync(join(app, "package-lock.json"), "utf8")).packages;
    const needed = lib.runtimePackages(lock);
    const files = ["/app/services/backend/dist/index.js", "/app/services/backend/dist/staff/main.js", ...needed.map((p) => `/app/${p}`)];
    globalThis.standIn = (args) => {
      if (args.includes("find")) return files.join("\n");
      if (args.includes("{{.Size}}")) return "1\n";
      if (args.includes("{{json .Config}}")) {
        return JSON.stringify({ Labels: { "org.opencontainers.image.revision": label }, Env: [`YAARIAN_COMMIT=${label}`] });
      }
      if (args.some((a) => a.endsWith("-versions"))) return JSON.stringify(Object.fromEntries(needed.map((p) => [p, lock[p]?.version])));
      if (args.some((a) => a.endsWith("-migrations"))) return JSON.stringify(hashes(applied));
      throw new Error(`stand-in does not know: ${args.join(" ")}`);
    };
    process.argv[2] = "stand-in-image";
    await import(`${pathToFileURL(file).href}?image`);
  } else {
    await import(pathToFileURL(file).href);
  }
}
