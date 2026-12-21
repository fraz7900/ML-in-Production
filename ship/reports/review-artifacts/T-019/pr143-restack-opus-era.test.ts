// F-T-019-2391 (Opus restack check of #143 at 4682874): the 1g-i webhook listener binds during plugin registration,
// before main's onReady era barrier (D-180) resets consent. A participant_joined arriving in that window is decided on
// the restored (pre-reset) consent, admitted, and its inbox row is marked done, so nothing re-checks it after the reset.
// Expected (D-180 "commit, then serve"; threat model TB2 "a call only with mutual, current consent"): no join decision
// before the barrier commits. This test FAILS on 4682874.
//
// Run from projects/yaarian/services/backend with the compose stack up:
//   npx vitest run --config <dir>/vitest.repro.config.mts
import type { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "BACKEND/src/app.js";
import { createWorld, joinedEvent, postSigned } from "BACKEND/src/join-fixtures.js";
import type { Media } from "BACKEND/src/rooms/media.js";
import { isolatedDatabase } from "BACKEND/src/test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
afterAll(async () => { await db?.close(); }, 15_000);

const storedEra = async (pool: Pool) => Number((await pool.query<{ era: string }>("SELECT era::text FROM consent_era")).rows[0]!.era);

it("decides no LiveKit join before the consent era barrier has committed", async () => {
  const w = await createWorld(db.pool); // accepted call, warmed up, mutual consent ON: the "restored" state
  const removed: string[] = [];
  const room = { name: w.id, sid: w.sid, metadata: w.nonce };
  const media = {
    rooms: async (names: string[]) => [room].filter((r) => names.includes(r.name)),
    participants: async () => [{ identity: w.identity.callee, sid: "PA_window" }],
    remove: async (_room: string, identity: string) => { removed.push(identity); },
    probe: async () => [room], open: async () => undefined, occupied: async () => false, close: async () => undefined,
  } as unknown as Media;
  expect(await storedEra(db.pool)).toBe(1);

  // A consent writer in flight holds the era row FOR SHARE, so the barrier (configured era 2) waits on it.
  const holder = await db.pool.connect();
  await holder.query("BEGIN");
  await holder.query("SELECT era FROM consent_era FOR SHARE");

  const config = { ...db.config, CONSENT_ERA: 2, LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_WEBHOOK_PORT: 0 };
  const app = buildApp({ config, pool: db.pool, media, redisPrefix: db.redisPrefix, maintenance: true });
  const ready = app.ready().then(() => "ready", (error: unknown) => error);
  try {
    let port: number | undefined;
    for (let i = 0; i < 300 && port === undefined; i += 1) {
      port = app.webhookAddress()?.port;
      if (port === undefined) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const eraWhileListening = await storedEra(db.pool);
    const event = joinedEvent(w, "PA_window");
    const reply = port === undefined ? undefined : await postSigned(port, event);
    const inbox = (await db.pool.query("SELECT state FROM livekit_inbox WHERE event_id = $1", [event.id])).rows;
    const consentsDuringWindow = Number((await db.pool.query("SELECT count(*) FROM consents WHERE friendship_id = $1", [w.friendship])).rows[0].count);

    await holder.query("COMMIT");
    expect(await ready).toBe("ready");
    const consentsAfter = Number((await db.pool.query("SELECT count(*) FROM consents WHERE friendship_id = $1", [w.friendship])).rows[0].count);

    // Evidence printed for the review record.
    console.log(JSON.stringify({ webhookBoundBeforeBarrier: port !== undefined, eraWhileListening, reply, inbox,
      consentsDuringWindow, consentsAfter, storedEraAfter: await storedEra(db.pool), removed }));

    // The required behaviour: the listener is not serving joins before the barrier has stored era 2, OR the join was
    // removed. On 4682874 the listener serves at era 1 and the join is admitted (inbox done, nothing removed).
    const admittedOnRestoredConsent = port !== undefined && eraWhileListening === 1 && reply?.status === 204
      && inbox[0]?.state === "done" && !removed.includes(w.identity.callee);
    expect(admittedOnRestoredConsent).toBe(false);
  } finally {
    await holder.query("ROLLBACK").catch(() => undefined);
    holder.release();
    await ready;
    await app.close();
  }
}, 30_000);
