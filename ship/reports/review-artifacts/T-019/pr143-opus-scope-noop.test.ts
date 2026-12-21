// PR #143 Opus round-1 probe (F-T-019-2322): LIVEKIT_ROOM_SCOPE is validated but read by no code, so the scope that
// staging and production are required to set (exclusive) behaves exactly like own_calls: a room that is no call of
// this database is ignored with 204 and a count. This records current behaviour (it passes at the PR head); the point
// is that the D-188 note and the join-check.ts comment do not say that `exclusive` has no effect until section 4.4.
import { afterEach, expect, it } from "vitest";

import { buildApp } from "../../src/app.js";
import { readConfig } from "../../src/config.js";
import { createWorld, joinedEvent, postSigned } from "../../src/join-fixtures.js";
import type { Media } from "../../src/rooms/media.js";
import { isolatedDatabase } from "../../src/test-db.js";

const open: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (open.length) await open.pop()!(); });

it.each(["own_calls", "exclusive"])("scope %s: a foreign room is ignored identically", async (scope) => {
  const db = await isolatedDatabase();
  open.push(() => db.close());
  const mediaCalls: string[] = [];
  const record = (name: string) => async () => { mediaCalls.push(name); return []; };
  const media = { rooms: record("rooms"), participants: record("participants"), removeParticipant: record("remove"),
    deleteRoom: record("delete"), createRoom: record("create") } as unknown as Media;
  const lines: string[] = [];
  const config = readConfig({ DEPLOY_ENV: "test", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_WEBHOOK_PORT: "0",
    LIVEKIT_ROOM_SCOPE: scope, DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL });
  const app = buildApp({ config, pool: db.pool, media, redisPrefix: db.redisPrefix, log: (line) => lines.push(line) });
  open.push(() => app.close());
  await app.ready();
  const world = await createWorld(db.pool);
  const foreign = { ...joinedEvent(world, "PA_foreign"), room: { name: "orphan_room_no_call", sid: "RM_orphan" } };
  const reply = await postSigned(app.webhookAddress()!.port, foreign);
  expect(reply).toEqual({ status: 204, body: "" });
  expect(lines.some((line) => line.includes('"livekit_event_ignored"'))).toBe(true);
  expect(mediaCalls).toEqual([]);
});
