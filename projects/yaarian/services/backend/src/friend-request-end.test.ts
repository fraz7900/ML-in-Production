import { newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { lockPairKeys, transact } from "./db.js";
import { Delivery } from "./delivery.js";
import { expireRequests } from "./friends.js";
import { idleMedia } from "./pair-lock-harness.js";
import { callPeople, type Person } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const states = ["pending", "accepted", "declined", "cancelled", "expired"];
const cases = states.flatMap((status) => [false, true].map((held) => [status, held] as const));
const wire = ({ statusCode, body }: { statusCode: number; body: string }) => [statusCode, body];

describe.skipIf(skipDbTests)("friend requests end by the stored line", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, media: idleMedia });
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => {
    try { await app?.close(); } finally { await suite?.close(); }
  });
  const sql = (query: string, args: unknown[] = []) => suite.pool.query(query, args);
  const line = (hours = 48) => sql("UPDATE erase_line SET line = now() - $1 * interval '1 hour'", [hours]);
  const action = (id: string, who: Person, name = "accept") =>
    people.send("POST", `/v1/friend-requests/${id}/actions`, who, { requestId: id, action: name });
  async function seed(status: string, held: boolean, hours: number) {
    const sender = await people.person();
    const recipient = await people.person();
    const ids = [sender.accountId, recipient.accountId];
    const id = newOpaqueId("freq");
    await sql(`INSERT INTO friend_requests (id, sender, recipient, status, held, intro_prompt_id, created_at, expires_at)
      SELECT $1,$2,$3,$4,$5,'new_here', expiry - interval '14 days', expiry
      FROM (SELECT now() - $6 * interval '1 hour' AS expiry) t`, [id, ...ids, status, held, hours]);
    return { id, ids, sender, recipient };
  }

  it.each(cases)("lists and acts on %s, held %s, only up to the line", async (status, held) => {
    await line();
    for (const hours of [47, 49]) {
      const { id, sender, recipient } = await seed(status, held, hours);
      const missing = newOpaqueId("freq");
      for (const who of [sender, recipient]) {
        const visible = hours === 47 && (who === sender || !held);
        const list = await people.send("GET", "/v1/friend-requests", who);
        expect(list.json<{ items: Array<{ id: string }> }>().items.some((item) => item.id === id)).toBe(visible);
        for (const name of ["accept", "decline", "cancel"]) {
          const absent = wire(await action(missing, who, name));
          expect(absent[0]).toBe(404);
          const reply = wire(await action(id, who, name));
          if (visible) expect(reply[0]).toBe(409);
          else expect(reply).toEqual(absent);
        }
      }
    }
  });

  it.each([false, true])("answers 404 after the pair wait, row removed %s", async (removed) => {
    await line(50);
    const { id, ids, recipient } = await seed("pending", false, 49);
    const reply = await people.whileHeld(
      (db) => lockPairKeys(db as PoolClient, ids, "exclusive"), () => action(id, recipient), async () => {
        await line();
        if (removed) expect((await sql("DELETE FROM friend_requests WHERE id = $1", [id])).rowCount).toBe(1);
      },
    );
    expect(wire(reply)).toEqual(wire(await action(newOpaqueId("freq"), recipient)));
  });

  it("expires unknown rows silently and still tells for known rows", async () => {
    await sql("UPDATE friend_requests SET status = 'expired' WHERE status = 'pending'");
    await line();
    const old = await seed("pending", false, 49);
    const known = await seed("pending", false, 47);
    const deliver = vi.fn();
    await transact(suite.pool, (db) => expireRequests(db, deliver, new Delivery(undefined)));
    expect(deliver.mock.calls.map(([audience]) => audience)).toEqual([known.ids]);
    expect((await sql("SELECT status FROM friend_requests WHERE id = $1", [old.id])).rows).toEqual([{ status: "expired" }]);
  });
});
