// F-T-041-382: do the SQL shapes equal the contract, and does a real LiveKit SID fit? Copy to services/backend/src.
import { CallId, newOpaqueId, opaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { readConfig } from "./config.js";
import { liveKitMedia } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); }, 30_000);
afterAll(async () => { await db?.close(); }, 30_000);

const matches = async (re: string, values: string[]) => (await db.pool.query<{ ok: boolean }>(
  "SELECT v ~ $2 AS ok FROM unnest($1::text[]) WITH ORDINALITY t(v, n) ORDER BY n", [values, re])).rows.map((r) => r.ok);
const rule = async (name: string) => (await db.pool.query<{ def: string }>(
  "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = $1 AND connamespace = current_schema()::regnamespace", [name])).rows[0]!.def;

it("the SQL rule equals the contract for call ids and room nonces", async () => {
  for (const [prefix, schema, name] of [["call", CallId, "calls_talk_id_shape"], ["room", opaqueId("room"), "calls_talk_room_nonce_shape"]] as const) {
    const re = /'(\^[^']+\$)'/.exec(await rule(name))![1]!;
    const made = Array.from({ length: 3000 }, () => newOpaqueId(prefix));
    const odd = [...Array.from({ length: 80 }, (_, n) => `${prefix}_${"a".repeat(n)}`), `legacy:${prefix}_${"a".repeat(22)}`,
      ...["\n", "\r", "\u2028", " ", "\u00e9", "\uff41", "\t"].flatMap((x) =>
        [`${prefix}_${"a".repeat(22)}${x}`, `${x}${prefix}_${"a".repeat(22)}`, `${prefix}_${"a".repeat(11)}${x}${"a".repeat(11)}`])];
    expect((await matches(re, made)).every(Boolean)).toBe(true);
    expect(await matches(re, odd)).toEqual(odd.map((v) => schema.safeParse(v).success));
    console.log(prefix, "made length", new Set(made.map((m) => m.length)));
  }
});

it("a real LiveKit SID fits", async () => {
  const media = liveKitMedia(readConfig({ NODE_ENV: "test", DEPLOY_ENV: "test" }));
  const name = newOpaqueId("call");
  const sid = await media.open(name, newOpaqueId("room"));
  try {
    console.log("real sid shape", sid.slice(0, 3) + sid.slice(3).replace(/[A-Za-z0-9]/g, "x"));
    expect(await matches("^RM_[A-Za-z0-9_-]{1,253}$", [sid])).toEqual([true]);
  } finally { await media.close(name, []); }
});
