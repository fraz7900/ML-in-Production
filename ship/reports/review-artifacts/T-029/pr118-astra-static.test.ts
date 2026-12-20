// Copy alongside lock-sites.ts and run with Vitest. F-T-029-303
import { expect, it } from "vitest";
import { scanSource, s0Violations } from "./lock-sites.js";

for (const [name, file, source] of [
  ["late shared key on a pool", "db.ts", [
    "async function lockAccounts(db, a, b) {",
    '  await db.query("SELECT * FROM accounts FOR UPDATE")',
    '  await pool.query("SELECT pg_advisory_xact_lock_shared(1,2)")',
    "}",
  ].join("\n")],
  ["direct membership account lock", "friends.ts", [
    'app.post("/v1/friend-requests", async () => {',
    '  await db.query("SELECT * FROM accounts FOR UPDATE")',
    "})",
  ].join("\n")],
  ["second session fence", "rooms/media.ts", 'await db.query("SELECT pg_advisory_lock(1,2)")'],
  ["session lock with legal whitespace", "friends.ts", 'await db.query("SELECT pg_advisory_lock (1,2)")'],
] as const) {
  it(`F-T-029-303 rejects ${name}`, () => {
    const sources = new Map([["db.ts", 'await db.query("SELECT pg_advisory_xact_lock_shared(1,2)")'], [file, source]]);
    const sites = [...sources].flatMap(([path, text]) => scanSource(path, text));
    expect(s0Violations(sites, sources).some(({ site }) => site.file === file)).toBe(true);
  });
}
