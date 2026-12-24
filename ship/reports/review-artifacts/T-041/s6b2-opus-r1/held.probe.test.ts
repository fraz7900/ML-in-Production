// Point 2: a request row that is locked for a long time, and a row the contract refuses.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isolatedDatabase } from "@src/test-db.js";

import { act, ask, persons, server, sleep, statusOf, stored, type Server, type Suite } from "./kit.js";

describe("a held row", () => {
  let suite: Suite;
  let on: Server;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    on = server(suite, "held");
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  });
  afterAll(async () => { await on?.close(); await suite?.close(); });

  async function holding<T>(id: string, work: (release: () => Promise<void>) => Promise<T>): Promise<T> {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]);
    let open = true;
    const release = async () => { if (open) { open = false; await client.query("ROLLBACK"); } };
    try { return await work(release); } finally { await release(); client.release(); }
  }
  const counts = async (a: string, b: string) => (await suite.pool.query(`SELECT
    (SELECT status FROM accounts WHERE id = $1) AS account, (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS sessions,
    (SELECT count(*)::int FROM blocks WHERE blocker = $2 AND target = $1) AS blocks,
    (SELECT count(*)::int FROM accounts WHERE line_id = (SELECT line_id FROM accounts WHERE id = $1)) AS line`, [a, b])).rows[0];

  it("closing: 503 after its 5 s, nothing stored, and it works afterwards", async () => {
    const [gone, other] = await persons(suite, on, 2);
    const id = await stored(suite, gone!, other!);
    const before = await counts(gone!.accountId, other!.accountId);
    const close = await on.people.closing(gone!);
    await holding(id, async () => {
      const started = performance.now();
      const reply = await close();
      console.log("closing", reply.statusCode, reply.body, Math.round(performance.now() - started));
      expect(reply.statusCode).toBe(503);
    });
    expect([await statusOf(suite, id), await counts(gone!.accountId, other!.accountId)]).toEqual(["pending", before]);
    expect((await close()).statusCode).toBe(201);
    expect(await statusOf(suite, id)).toBe("withdrawn_closed");
  });

  it("block: how long, what the blocker reads, and whether it is stored", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    await holding(id, async (release) => {
      const started = performance.now();
      setTimeout(() => void release(), 3_000);
      const reply = await on.people.block(b!, a!);
      console.log("block, row held 3 s:", reply.statusCode, reply.body, Math.round(performance.now() - started));
      expect(reply.statusCode).toBe(204);
    });
    const [c, d] = await persons(suite, on, 2);
    const held = await stored(suite, c!, d!, { held: true });
    await holding(held, async () => {
      const started = performance.now();
      const reply = await on.people.block(d!, c!);
      console.log("block, held request's row locked for good:", reply.statusCode, reply.body, Math.round(performance.now() - started),
        "events of other acts meanwhile", (await counts(c!.accountId, d!.accountId)));
    });
    console.log("status after", await statusOf(suite, held), await counts(c!.accountId, d!.accountId));
    expect((await on.people.block(d!, c!)).statusCode).toBe(204);
    expect(await statusOf(suite, held)).toBe("withdrawn_block");
  });

  it("a row the contract refuses (kind `open`): block and closing", async () => {
    const [a, b, c] = await persons(suite, on, 3);
    const one = await stored(suite, a!, b!, { kind: "open" });
    const block = await on.people.block(b!, a!);
    console.log("poison block", block.statusCode, block.body, await statusOf(suite, one), await counts(a!.accountId, b!.accountId));
    const two = await stored(suite, c!, b!, { kind: "open" });
    const closing = await (await on.people.closing(c!))();
    console.log("poison closing", closing.statusCode, closing.body, await statusOf(suite, two), await counts(c!.accountId, b!.accountId));
  });

  it("a new account on the same phone: no requests, counts over the line, none over the other's line", async () => {
    const [a, b, c] = await persons(suite, on, 3);
    const first = await ask(on, a!, b!);
    expect(first.statusCode).toBe(201);
    expect((await act(on, a!, first.json().id, "cancel")).statusCode).toBe(200);
    expect((await ask(on, a!, b!)).statusCode).toBe(201);
    const fresh = (await (await on.people.closing(a!))()).json();
    await suite.pool.query("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = $1", [fresh.accountId]);
    expect((await on.people.send("GET", "/v1/talk-requests", fresh)).json()).toEqual({ items: [] });
    const again = await ask(on, fresh, b!);
    expect([again.statusCode, again.json()]).toEqual([429, { error: "person_limit" }]);
    expect((await on.people.send("GET", `/v1/talk-requests/${first.json().id}`, fresh)).statusCode).toBe(404);
    const other = await ask(on, fresh, c!);
    expect(other.statusCode).toBe(201);
    // B's new account: no 429 for the asker, who is at two for the old one.
    const freshB = (await (await on.people.closing(b!))()).json();
    await suite.pool.query("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = $1", [freshB.accountId]);
    expect((await act(on, fresh, other.json().id, "cancel")).statusCode).toBe(200);
    expect((await ask(on, fresh, freshB)).statusCode).toBe(201);
    expect((await on.people.send("GET", "/v1/talk-requests", freshB)).json().items).toHaveLength(1);
    // A day's twenty, all made by the old account.
    const [d, e] = await persons(suite, on, 2);
    for (let i = 0; i < 20; i++) {
      await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key,
        status, created_at, expires_at, closed_at) VALUES ($1,'practice',$2,$3,'en','practice_short',gen_random_uuid()::text,'expired',
        now() - interval '1 hour', now() - interval '59 minutes', now() - interval '59 minutes')`,
      [newOpaqueId("treq"), d!.accountId, c!.accountId]);
    }
    const freshD = (await (await on.people.closing(d!))()).json();
    await suite.pool.query("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = $1", [freshD.accountId]);
    expect((await ask(on, freshD, e!)).json()).toEqual({ error: "day_limit" });
    await sleep(1);
  });
});
