// PR #162 D-227 narrow check (Opus), tested at e7cbf0b. Copy into projects/yaarian/services/backend/src and run with Vitest alone.
// Each case states the CORRECT behaviour and fails at e7cbf0b (all MINOR, new in 8bbeeef..e7cbf0b).
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";
import { expectSameToken, tokenView, type TokenReply } from "./test-token-oracle.js";

const T0 = 1_800_000_000_000;
function view(sentAt: number, lifetimeS: number) {
  const nowS = Math.floor(sentAt / 1000);
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const payload = { iss: "key", sub: "id", name: "h", video: { room: "c", roomJoin: true }, exp: nowS + lifetimeS, nbf: nowS };
  const reply: TokenReply = { statusCode: 200, json: () => ({ token: `${part({ alg: "HS256" })}.${part(payload)}.s`,
    serverUrl: "wss://x.test", expiresAt: new Date(payload.exp * 1000).toISOString() }) };
  return tokenView(reply, sentAt, sentAt + 20);
}

describe("F-T-029-2381: the 2 s lifetime tolerance masks a 58 s parked token when a second boundary falls between the requests", () => {
  // Twin sent at .900 s, parked mint 150 ms later at .050 s of the next second (the measured H-104 gap is ~140 ms): a 58 s token.
  it("rejects a 58 s parked token against the twin's 60 s", () => {
    expect(() => expectSameToken(view(T0 + 1_050, 58), view(T0 + 900, 60))).toThrow();
  });
});

const src = fileURLToPath(new URL(".", import.meta.url));
function judge(old: string, replacement: string) {
  const sources = new Map(readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
    .map((entry) => [entry, readFileSync(src + entry, "utf8")] as const));
  const original = sources.get("safety/routes.ts")!;
  expect(original.split(old).length).toBe(2);
  sources.set("safety/routes.ts", original.replace(old, replacement));
  return s0Violations(sources).map((v) => v.rule).filter((rule) => rule.startsWith("S0-11"));
}

describe("F-T-029-2382: S0-11 binding check is by name only (block-scoped shadow of `target`)", () => {
  it("rejects lockPairKeys given a shadowing `const target = me`", () => {
    const keys = 'await lockPairKeys(db, [me, target], "shared");';
    expect(judge(keys, `{ const target = me; ${keys} }`)).not.toEqual([]);
  });
});

describe("F-T-029-2383: S0-11 table-LOCK check misses a statement that starts with a SQL comment", () => {
  it("rejects `/* x */ LOCK TABLE calls IN SHARE MODE` after the share", () => {
    const share = "await shareAccountRows(db, [me, target]);";
    expect(judge(share, `${share} await db.query("/* x */ LOCK TABLE calls IN SHARE MODE");`)).not.toEqual([]);
  });
});
