// Fresh Opus, round 1 of T-051 H10: how long the refusal takes for each kind of bad code, turn by turn on one connection.
import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it } from "vitest";

import { createInvitation } from "@src/auth/invitations.js";
import { registrar } from "@src/auth/replace.js";
import { Delivery } from "@src/delivery.js";
import type { Services } from "@src/services.js";
import { isolatedDatabase } from "@src/test-db.js";

const ROUNDS = 1_500;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

it("prints the times", async () => {
  // A table with some codes in it, so that the look-up is a real one.
  await db.pool.query(`INSERT INTO invitations (code_hash, expires_at) SELECT encode(sha256(convert_to(g::text, 'UTF8')), 'hex'), now() + interval '1 day'
    FROM generate_series(1, 2000) g`);
  await db.pool.query("ANALYZE invitations");
  const [used, expired] = [await createInvitation(db.pool, 3_600), await createInvitation(db.pool, 3_600)];
  await db.pool.query("UPDATE invitations SET used_at = now() WHERE code_hash = $1", [sha256(used)]);
  await db.pool.query("UPDATE invitations SET expires_at = now() WHERE code_hash = $1", [sha256(expired)]);
  const services = { pool: db.pool, config: { ...db.config, INVITATION_REQUIRED: true }, delivery: new Delivery(undefined, () => undefined) } as unknown as Services;
  const register = registrar(services);
  const unknown = "0123456789ABCDEF"; // pragma: allowlist secret
  const kinds: Record<string, unknown> = { missing: undefined, malformed: "x", unknownA: unknown, unknownB: unknown, used, expired };
  const times: Record<string, number[]> = Object.fromEntries(Object.keys(kinds).map((kind) => [kind, []]));
  for (let round = 0; round < ROUNDS; round++) {
    for (const kind of Object.keys(kinds).sort(() => Math.random() - 0.5)) {
      const started = performance.now();
      await expect(register({ installHash: sha256(randomUUID()), handle: "tim_er", clientVersion: "1.0.0", termsVersion: "2026-12-16",
        closeAccount: undefined, invitation: kinds[kind] }, new AbortController().signal)).rejects.toMatchObject({ status: 403 });
      if (round > 50) times[kind]!.push(performance.now() - started);
    }
  }
  for (const [kind, all] of Object.entries(times)) {
    const sorted = [...all].sort((a, b) => a - b);
    const at = (part: number) => sorted[Math.floor(sorted.length * part)]!.toFixed(3);
    console.log(`TIME ${kind}: quarter ${at(0.25)} median ${at(0.5)} three quarters ${at(0.75)} ms`);
  }
}, 180_000);
