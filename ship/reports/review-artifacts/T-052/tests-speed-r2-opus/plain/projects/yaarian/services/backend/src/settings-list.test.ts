// T-051 J2b (F-T-051-183): the README's one list of settings, held to config.ts, index.ts and the fixed words.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { commitOf, readConfig, startWarnings } from "./config.js";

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
    // The staff command reads its own three from the environment, beside the server's.
    const staff = names(read("src/staff/main.ts"), /\b(STAFF_[A-Z_]+): [a-z]+,/g);
    expect(staff).toEqual(["STAFF_NAME", "STAFF_ACCOUNT", "STAFF_ADULTS_ONLY"]);
    const said = ["DEPLOY_ENV", ...names(schema, /^ {4}([A-Z][A-Z0-9_]*):/gm), ...staff];
    expect(said.length).toBeGreaterThan(40);
    expect(rows.map((row) => quoted(row[0]!)[0]).sort()).toEqual(said.sort());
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

  // F-T-051-283: the README is public, so what it prints where a secret goes must never work as one.
  // F-T-051-401: also when the placeholder stands in quotes or has a comment behind it.
  it("refuses a placeholder where a secret or a key goes, however long it is", () => {
    const long = "<a long random value of your own, 32 characters or more>";
    const printed = Object.fromEntries(block.trim().split("\n").map((line) => {
      const at = line.indexOf("=");
      return [line.slice(0, at), line.slice(at + 1)];
    }));
    for (const name of ["DISCOVERY_CURSOR_SECRET", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"]) {
      const value = printed[name]!;
      for (const variant of [value, `"${value}"`, `'${value}'`, `${value} # comment`, long]) {
        expect(() => readConfig({ ...firstTest(), [name]: variant }), `${name}: ${variant}`).toThrow();
      }
      expect(() => readConfig({ DEPLOY_ENV: "development", [name]: long }), name).toThrow();
    }
  });

  // F-T-051-403: a good secret may contain `<` or `>` as long as it is not a placeholder.
  it("accepts good secrets that contain angle brackets", () => {
    const pad = "x".repeat(32);
    for (const secret of [`${pad}a<b${pad}`, `<a${pad}`, `${pad}a>`, `<a>b${pad}`]) {
      const config = readConfig({
        ...firstTest(),
        DISCOVERY_CURSOR_SECRET: secret,
        LIVEKIT_API_KEY: secret,
        LIVEKIT_API_SECRET: secret,
      });
      expect(config.DISCOVERY_CURSOR_SECRET).toBe(secret);
      expect(config.LIVEKIT_API_KEY).toBe(secret);
      expect(config.LIVEKIT_API_SECRET).toBe(secret);
    }
  });

  it("warns of a tester's app that can never be too old, and of calls without the webhook", () => {
    const unsaid = Object.fromEntries(Object.entries(firstTest()).filter(([name]) => name !== "MIN_CLIENT_VERSION"));
    expect(startWarnings(readConfig(unsaid))).toEqual(["min_client_version_unset"]);
    expect(startWarnings(readConfig({ DEPLOY_ENV: "development" }))).toEqual(["friend_calls_without_webhook"]);
    expect(startWarnings(readConfig({ DEPLOY_ENV: "development", FRIEND_CALLS_ENABLED: "false" }))).toEqual([]);
  });

  it("prints a full commit id and nothing else that is in the variable", () => {
    const hash = "0123456789".repeat(4);
    expect(commitOf(hash)).toBe(hash);
    for (const other of [undefined, "", "a secret", "abc1234", `${hash}\nmore`]) expect(commitOf(other)).toBe("unknown");
  });
});
