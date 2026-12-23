// Probe for D-329: how long does a legacy ON hold the pair key while a v3 ON of the friend waits for it (1 s lock cap)?
// It repeats the race of consent-notice.test.ts round 2, replies [4] and [5], on six pairs, and records the status and the legacy time.
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { expect, it } from "vitest";

import { buildApp } from "./app.js";
import { isolatedDatabase } from "./test-db.js";

const RUN_MS = 45_000;
const PAIRS = 3;

it("D-329 legacy ON against v3 ON on one pair", { timeout: 90_000 }, async () => {
  const suite = await isolatedDatabase();
  const app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true },
    push: { standard: async () => undefined, voip: async () => undefined } });
  await app.ready();
  const put = (url: string, who: RegisterResponse, payload: object) =>
    app.inject({ method: "PUT", url, headers: { authorization: `Bearer ${who.sessionToken}` }, payload });
  let handles = 0;
  const user = async () => RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
    handle: `pairkey_${++handles}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json());
  const legacyMs: number[] = [];
  const statuses: Record<string, number> = {};
  const end = Date.now() + RUN_MS;
  const pair = async () => {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1)) as [RegisterResponse, RegisterResponse];
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())",
      [id, a.accountId, b.accountId]);
    const writers = new Map([[a, { writer: randomUUID(), seq: 0 }], [b, { writer: randomUUID(), seq: 0 }]]);
    const v3 = (who: RegisterResponse, enabled: boolean) => {
      const entry = writers.get(who)!;
      return put(`/v3/friendships/${id}/call-consent`, who, { friendshipId: id, enabled, writer: entry.writer, op: randomUUID(),
        writeSeq: ++entry.seq, base: 0, era: 1 });
    };
    const legacy = async (who: RegisterResponse, enabled: boolean) => {
      const started = performance.now();
      const reply = await put(`/v1/friendships/${id}/call-consent`, who, { friendshipId: id, enabled });
      legacyMs.push(performance.now() - started);
      return reply;
    };
    while (Date.now() < end) {
      const replies = [...await Promise.all([v3(a, false), legacy(b, false)]), ...await Promise.all([legacy(a, true), v3(b, true)])];
      for (const reply of replies) statuses[reply.statusCode] = (statuses[reply.statusCode] ?? 0) + 1;
    }
  };
  await Promise.all(Array.from({ length: PAIRS }, pair));
  await app.close();
  await suite.close();
  legacyMs.sort((x, y) => x - y);
  const at = (part: number) => Math.round(legacyMs[Math.min(legacyMs.length - 1, Math.floor(part * legacyMs.length))]!);
  writeFileSync(process.env.PROBE_OUT!, JSON.stringify({ statuses, legacyWrites: legacyMs.length, p50: at(0.5), p95: at(0.95), max: at(1) }) + "\n");
  expect(legacyMs.length).toBeGreaterThan(0);
});
