// P12 with one fault: node e2e-faults.mjs <name>. Runs scripts/e2e-practice-app.ts as it is, against a copy of the app.
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../projects/yaarian");
const app = join(root, "apps/mobile");
const faults = {
  none: [],
  signOutForgets: [["practice/PracticeRuntime.ts", `      if (!(state.phase === "joining" && state.request?.callId === held)) feed({ type: "cancel" });\n`, ""]],
  askerNeverReads: [["practice/practiceScope.ts", "        create: (input) => own.watching(api.create(input)),\n", "        create: (input) => own.watching(api.create(input)),\n        one: () => new Promise(() => undefined),\n"]],
  sayWhy: [["viewmodel/practiceWait.ts", "text: texts.noCallText(who)", "text: `${texts.noCallText(who)} (${Date.now() % 7})`"]],
  ownCallRuntimeBroken: [["calls/callRuntime.ts", "export function createCallRuntime", "throw new Error(\"the app's own call runtime was loaded\");\nexport function createCallRuntime"]],
  heldClosedAtOnce: "server",
  acceptNotMine: "server",
};
const name = process.argv[2];
const changes = faults[name];
if (changes === undefined) throw new Error("unknown fault");
const dir = join(here, "copies", `e2e-${name}`);
mkdirSync(dir, { recursive: true });
for (const part of ["src", "test-support", "e2e"]) cpSync(join(app, part), join(dir, part), { recursive: true, force: true });
if (changes !== "server") for (const [file, from, into] of changes) {
  const path = join(dir, "src", file);
  const text = readFileSync(path, "utf8");
  if (text.split(from).length !== 2) throw new Error(`${name}: ${text.split(from).length - 1} places in ${file}`);
  writeFileSync(path, text.replace(from, () => into));
}
const config = {
  rootDir: dir, testEnvironment: "node", testMatch: ["<rootDir>/e2e/*.e2e.ts"],
  transform: { "^.+\\.[tj]sx?$": [join(root, "node_modules/babel-jest"), { presets: [join(root, "node_modules/babel-preset-expo")] }] },
  transformIgnorePatterns: ["/node_modules/(?!expo/virtual/)"],
  moduleNameMapper: { "^(react-native|expo-crypto|expo-secure-store)$": "<rootDir>/e2e/native.cjs", "^@yaarian/shared$": join(root, "packages/shared/dist/index.js") },
  modulePaths: [join(app, "node_modules"), join(root, "node_modules")],
  setupFiles: changes === "server" ? [join(here, "server-faults.cjs")] : [],
  cacheDirectory: join(here, "cache", `e2e-${name}`), testTimeout: 90_000,
};
const file = join(dir, "jest.config.json");
writeFileSync(file, JSON.stringify(config, null, 2));
const done = spawnSync(join(root, "node_modules/.bin/tsx"), ["scripts/e2e-practice-app.ts"], {
  cwd: root, encoding: "utf8", maxBuffer: 1e8, timeout: 280_000,
  env: { ...process.env, NODE_OPTIONS: `--require ${join(here, "swap-config.cjs")}`, P12_CONFIG: file, ...(changes === "server" ? { P12_SERVER_FAULT: name } : {}) },
});
const out = done.stdout + done.stderr;
writeFileSync(join(dir, "run.log"), out);
const failed = out.split("\n").filter((line) => /^\s+● /.test(line)).map((line) => line.trim().slice(2));
const line = `${done.status === 0 ? "GREEN" : "red  "} p12 ${name} | ${/Tests:.*total/.exec(out)?.[0] ?? "NO TEST RAN"} | ${[...new Set(failed)].join(" ; ")}`;
console.log(line);
appendFileSync(join(here, "faults.log"), `${line}\n`);
if (process.argv.includes("-v")) console.log(out.slice(0, 5000));
