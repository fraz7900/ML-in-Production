// Makes changed copies under ./mutants/<name>/scripts and runs the PR's own test against each, one at a time.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const yaarian = join(here, "..", "..");
const src = join(yaarian, "scripts");
const C = "phone-test-cleanup.ts";
const B = "e2e-backend.ts";
const mutants = [
  ["control", C, "", ""],
  ["stack-order", C, "let i = this.entries.length - 1; i >= 0; i--", "let i = 0; i < this.entries.length; i++"],
  ["stack-no-share", C, "if (this.activeRun !== null) return this.activeRun;", ""],
  ["stack-no-share-no-done", C, "if (this.activeRun !== null) return this.activeRun;", "", "if (entry.done) continue;", ""],
  ["note-no-mode", C, ", mode: 0o600 }", " }"],
  ["note-no-chmod", C, "  chmodSync(notePath, 0o600);\n", ""],
  ["note-no-version-check", C, "(raw as { version?: unknown }).version !== 1", "false"],
  ["proc-wrong-field", C, "fields[19]", "fields[0]"],
  ["proc-first-bracket", C, "stat.lastIndexOf", "stat.indexOf"],
  ["same-ignore-time", C, "current !== null && current === record.startTime", "current !== null"],
  ["db-no-guard", C, "if (!DB_NAME_RE.test(database))", "if (false)"],
  ["db-loose-name", C, "/^yaarian_e2e_[0-9a-f]{24}$/", "/^yaarian_e2e_/"],
  ["db-force", C, '`DROP DATABASE "${database}"`', '`DROP DATABASE "${database}" WITH (FORCE)`'],
  ["db-no-end", C, "await admin.end();", ""],
  ["san-ip", C, 'match === "127.0.0.1" ? match', "true ? match"],
  ["san-handle", C, '  out = out.replace(/@[a-zA-Z0-9_.-]{3,}/g, "[redacted-handle]");\n', ""],
  ["be-planned-after-create", B, "      await options.onDatabasePlanned?.(namespace);\n", "", "        database = namespace;\n", "        database = namespace;\n        await options.onDatabasePlanned?.(namespace);\n"],
  ["be-database-late", B, "        database = namespace;\n", "", "      child.on(\"error\"", "      queueMicrotask(() => { database = namespace; });\n      child.on(\"error\""],
  ["be-hook-before-child-known", B, "child = spawnFn(", "const c2 = spawnFn(", "child.on(\"error\", () => { spawnFailed = true; });\n      if (child.pid !== undefined) {\n        await options.onProcessStarted?.(child.pid);\n      }", "c2.on(\"error\", () => { spawnFailed = true; });\n      await options.onProcessStarted?.(c2.pid!);\n      child = c2;"],
  ["be-no-stop", B, "if (child) await stop(child);", ""],
  ["be-ttl-ignored", B, "env.LIVEKIT_TOKEN_TTL_SECONDS = options.liveKitTokenTtlSeconds;", ""],
  ["be-age-option-ignored", B, 'options.warmupMinAgeHours ?? "24"', '"24"'],
  ["be-ring-default", B, '?? "2",\n      };', '?? "60",\n      };'],
];

for (const [name, file, ...pairs] of mutants) {
  const dir = join(here, "mutants", name, "scripts");
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(src)) if (entry.endsWith(".ts")) copyFileSync(join(src, entry), join(dir, entry));
  let text = readFileSync(join(src, file), "utf8");
  let applied = true;
  for (let i = 0; i < pairs.length; i += 2) {
    if (!text.includes(pairs[i])) applied = false;
    text = text.replace(pairs[i], () => pairs[i + 1]);
  }
  writeFileSync(join(dir, file), text);
  const res = spawnSync(join(yaarian, "node_modules", ".bin", "tsx"), ["--test", join(dir, "phone-test-cleanup.test.ts")],
    { cwd: yaarian, encoding: "utf8", timeout: 20_000 });
  const failed = [...res.stdout.matchAll(/^\s*✖ (.{0,50})/gm)].map((m) => m[1]);
  console.log(`${applied ? "" : "NOT APPLIED "}${name}: ${res.status === 0 ? "green (survives)" : `red [${failed[0] ?? res.signal}]`}`);
}
