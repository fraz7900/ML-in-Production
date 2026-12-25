// T-051 J2b (F-T-051-183): the README's one list of settings, held to config.ts, index.ts and the fixed words.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { readConfig, startWarnings } from "./config.js";

const root = new URL("..", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), "utf8");
const readme = read("README.md");
const section = readme.slice(readme.indexOf("\n## Settings\n"), readme.indexOf("\n## Build and image\n"));
const rows = section.split("\n").filter((line) => line.startsWith("| `"))
  .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
const quoted = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((found) => found[1]!);
const names = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((found) => found[1]!);

const configSource = read("src/config.ts");
const schema = configSource.slice(configSource.indexOf("const values = z.object({"), configSource.indexOf("}).superRefine("));
const indexSource = read("src/index.ts");
const startupCodes = names(indexSource.slice(indexSource.indexOf("const STARTUP_CODES"), indexSource.indexOf("function startupCode")),
  /"([a-z_]+)"/g);
const warningCodes = names(configSource, /warnings\.push\("([a-z_]+)"\)/g);
const block = /```env\n([\s\S]*?)```/.exec(section)![1]!;
const firstTest = () => Object.fromEntries(block.trim().split("\n").map((line) => {
  const at = line.indexOf("=");
  return [line.slice(0, at), line.slice(at + 1).replaceAll(/<[^>]*>/g, "x".repeat(32))];
}));

describe("the README's list of settings", () => {
  it("names every setting the server reads, once, and no other", () => {
    const read = ["DEPLOY_ENV", ...names(schema, /^ {4}([A-Z][A-Z0-9_]*):/gm)];
    expect(read.length).toBeGreaterThan(40);
    expect(rows.map((row) => quoted(row[0]!)[0]).sort()).toEqual(read.sort());
  });

  it("gives the defaults that development has", () => {
    const development = readConfig({ DEPLOY_ENV: "development" }) as unknown as Record<string, unknown>;
    let checked = 0;
    for (const [name, , fallback] of rows) {
      const said = /^`([^`]+)`( in development)?$/.exec(fallback!)?.[1];
      if (said === undefined) continue;
      expect(String(development[quoted(name!)[0]!]), name).toBe(said);
      checked++;
    }
    expect(checked).toBeGreaterThan(30);
  });

  it("knows every word the start can say, and no other", () => {
    expect(startupCodes).toContain("friend_calls_setting_required");
    expect(warningCodes).toHaveLength(2);
    const known = [...startupCodes, ...warningCodes, "startup_failed", "deploy_env_required"];
    const listed = new Set(rows.flatMap((row) => quoted(row[4]!)));
    expect([...listed].sort()).toEqual(known.sort());
  });

  it("has a block for the first outside test that starts with no missing setting and no warning", () => {
    const config = readConfig(firstTest());
    expect(config).toMatchObject({ DEPLOY_ENV: "staging", FRIEND_CALLS_ENABLED: false, INVITATION_REQUIRED: true,
      friendCallsSettingMissing: false, invitationSettingMissing: false });
    expect(startWarnings(config)).toEqual([]);
  });

  it("warns of a tester's app that can never be too old, and of calls without the webhook", () => {
    const unsaid = Object.fromEntries(Object.entries(firstTest()).filter(([name]) => name !== "MIN_CLIENT_VERSION"));
    expect(startWarnings(readConfig(unsaid))).toEqual(["min_client_version_unset"]);
    expect(startWarnings(readConfig({ DEPLOY_ENV: "development" }))).toEqual(["friend_calls_without_webhook"]);
    expect(startWarnings(readConfig({ DEPLOY_ENV: "development", FRIEND_CALLS_ENABLED: "false" }))).toEqual([]);
  });

  it("begins the log with the commit and the warnings", () => {
    const start = (commit: string | undefined) => spawnSync(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: fileURLToPath(root), encoding: "utf8", timeout: 20_000,
      // A database that is not there: the start gets as far as its first lines and no further.
      env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: "postgresql://127.0.0.1:1/example",
        REDIS_URL: "redis://127.0.0.1:1", PORT: "0", ...(commit === undefined ? {} : { YAARIAN_COMMIT: commit }) } }).stdout;
    const hash = "0123456789".repeat(4);
    expect(start(hash).split("\n").slice(0, 2)).toEqual([`{"commit":"${hash}"}`, '{"error":"friend_calls_without_webhook"}']);
    // Whatever else is in the variable is not printed.
    for (const other of [undefined, "a secret", `${hash}\nmore`]) {
      expect(start(other).split("\n")[0]).toBe('{"commit":"unknown"}');
    }
  }, 60_000);
});
