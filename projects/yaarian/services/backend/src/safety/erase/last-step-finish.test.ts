// T-052 S6a2: erased_at is set only when a count over every table that must be empty finds nothing. A row is written by
// SQL only where no real step can leave it there: in the tests of what arrives late, and of each column the count asks.
import { randomUUID } from "node:crypto";
import { newOpaqueId } from "@yaarian/shared";
import { describe, expect, it } from "vitest";

import { createInvitation, deleteExpiredInvitations } from "../../auth/invitations.js";
import { lockPairKeys, transact } from "../../db.js";
import { Delivery } from "../../delivery.js";
import { suspend } from "../../staff/decide.js";
import { readReport } from "../../staff/report.js";
import type { Person } from "../../test-call-ends.js";
import { skipDbTests } from "../../test-db.js";
import { eraseChatStep } from "./chat-step.js";
import { eraseConsentStep } from "./consent-step.js";
import { accountEraseWorkSql, eraseBarePairStep, finishAccountStep } from "./last-step.js";
import { eraseMap, type EraseTable } from "./map.js";
import { lastStepWorld } from "./test-last-step.js";

const toAccounts = (entry: EraseTable) => Object.values(entry.foreignKeys ?? {})
  .filter(([link]) => link.endsWith(" → accounts(id)")).map(([link]) => link.split(" ")[0]!);
const COLUMNS = Object.entries(eraseMap).filter(([, entry]) => entry.disposition === "goes")
  .flatMap(([table, entry]) => toAccounts(entry).map((column) => [table, column] as const));

// The "goes" tables that no question of the count reaches: no key to an account, and no sure parent that is reached.
function unreached(map: Record<string, EraseTable>): string[] {
  const goes = Object.entries(map).filter(([, entry]) => entry.disposition === "goes");
  const reached = new Set(goes.filter(([, entry]) => toAccounts(entry).length).map(([table]) => table));
  for (let pass = 0; pass < goes.length; pass++) {
    for (const [table, entry] of goes) {
      const hangs = Object.values(entry.foreignKeys ?? {}).some(([link, , , action]) =>
        action !== "set null" && action !== "set default" && reached.has(/→ (\w+)\(/.exec(link)![1]!));
      if (hangs) reached.add(table);
    }
  }
  return goes.map(([table]) => table).filter((table) => !reached.has(table));
}

describe.skipIf(skipDbTests)("the last step of an erasing (T-052 S6a2)", { timeout: 60_000 }, () => {
  const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
  const { sql, two, friends, age, remove, profile, erased, pairSteps, requestsGone, hashesGone, justBefore, stopped } = world;
  const bare = (id: string) => eraseBarePairStep(world.pool, id);
  const finish = (who: Person) => finishAccountStep(world.pool, who.accountId);
  // Every table in which some row holds the account's id.
  async function holding({ accountId }: Person) {
    const found: string[] = [];
    for (const { name } of await sql<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = current_schema() ORDER BY 1")) {
      if ((await sql(`SELECT 1 FROM ${name} t WHERE strpos(t::text, $1) > 0 LIMIT 1`, [accountId])).length) found.push(name);
    }
    return found;
  }

  it("leaves of a deleted account the shell, the receipt, blocks and reports, and of the others all", async () => {
    const [[d, l], [m, n], [x, y]] = [await two(), await two(), await two()];
    const dl = await friends(d, l), lm = await friends(l, m);
    expect((await world.people.block(d, x)).statusCode).toBe(204);
    expect((await world.people.block(y, d)).statusCode).toBe(204);
    const [message] = await sql<{ id: string }>("SELECT id FROM messages WHERE sender = $1", [d.accountId]);
    for (const [by, extra] of [[n, { context: "profile" }], [l, { context: "chat", messageId: message!.id }]] as const) {
      const body = { targetAccountId: d.accountId, category: "other", ...extra };
      expect((await world.people.send("POST", "/v1/reports", by, body)).statusCode).toBe(204);
    }
    const [report] = await sql<{ id: string }>("SELECT id FROM reports WHERE reporter = $1", [n.accountId]);
    const asked = () => readReport(world.pool, { staff: "s1", account: l.accountId }, report!.id);
    const others = () => Promise.all(["friendships", "messages", "consents", "consent_owners", "pair_notice", "calls"]
      .map((table) => sql(`SELECT t.xmin::text, t::text AS row FROM ${table} t WHERE strpos(t::text, $1) > 0 ORDER BY 2`, [lm])));
    const before = await others();

    await erased(d);
    await pairSteps(dl);
    expect(await finish(d)).toBe("waits");
    expect(await asked()).toEqual({ answer: "you_know_them" });
    expect(await bare(dl)).toBe("deleted");
    expect(await asked()).toEqual({ answer: "cannot_tell" });
    await requestsGone(d);
    expect(await finish(d)).toBe("waits"); // the receipt's sign-in hash alone (F-T-052-941)
    await hashesGone();
    expect(await finish(d)).toBe("erased");
    expect(await holding(d)).toEqual(["account_erasures", "accounts", "blocks", "reports"]);
    expect(await others()).toEqual(before);
    const [stamp] = await sql("SELECT erased_at, profile_erased_at FROM accounts WHERE id = $1", [d.accountId]);
    expect(await finish(d)).toBe("already_done");
    expect(await sql("SELECT erased_at, profile_erased_at FROM accounts WHERE id = $1", [d.accountId])).toEqual([stamp]);
  });

  // Two more people, their friendship and a call of theirs, for rows that name D in one column only.
  let shared: Promise<{ x: Person; y: Person; xy: string; callId: string }> | undefined;
  const bystanders = () => shared ??= (async () => {
    const [x, y] = await two();
    const xy = await friends(x, y);
    const [{ id }] = await sql<{ id: string }>("SELECT id FROM calls WHERE friendship_id = $1", [xy]) as [{ id: string }];
    return { x, y, xy, callId: id };
  })();
  // One row that names `d` in `column`, and no other row that names them. A friendship also names `other`.
  async function write(table: string, column: string, d: string, other = "") {
    const { x, xy, callId } = await bystanders();
    const pair = column === "caller" || column === "requester" || column === "sender" ? [d, x.accountId] : [x.accountId, d];
    const rows: Record<string, () => Promise<unknown>> = {
      sessions: () => sql("INSERT INTO sessions VALUES ($1, $2, now())", [randomUUID(), d]),
      messages: () => sql("INSERT INTO messages VALUES ($1, $2, $3, 'x', now())", [newOpaqueId("msg"), xy, d]),
      consents: () => sql("INSERT INTO consents VALUES ($1, $2)", [xy, d]),
      consent_owners: () => sql("INSERT INTO consent_owners (friendship_id, account_id) VALUES ($1, $2)", [xy, d]),
      call_participants: () => sql("INSERT INTO call_participants VALUES ($1, $2, $3)", [callId, d, newOpaqueId("cp")]),
      call_attendance: () => sql(`INSERT INTO call_attendance (call_id, account_id, room_sid, participant_sid, joined_at)
        VALUES ($1, $2, 'RM_x', 'PA_x', now())`, [callId, d]),
      calls: () => sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
        VALUES ($1, $2, $3, $4, 'declined', now(), now() + interval '1 minute')`, [newOpaqueId("call"), xy, ...pair]),
      talk_requests: () => sql(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status,
        idempotency_key, created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short',
        'declined', $4, now(), now() + interval '1 minute', now())`, [newOpaqueId("treq"), ...pair, randomUUID()]),
      friend_requests: () => sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status,
        created_at, expires_at) VALUES ($1, $2, $3, 'new_here', 'declined', now(), now())`, [newOpaqueId("freq"), ...pair]),
      // The two ids of a friendship stand in byte order: the caller gives an `other` on the right side of `d`.
      friendships: async () => {
        const id = newOpaqueId("fshp");
        await sql("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())",
          [id, ...[d, other].sort()]);
        // Its triggers made rows too: without them the friendship row alone names D, and its test can take it away.
        await sql("DELETE FROM consent_owners WHERE friendship_id = $1", [id]);
        await sql("DELETE FROM pair_notice WHERE friendship_id = $1", [id]);
      },
      invitations: async () => {
        await createInvitation(world.pool, 3600, d);
        await sql("UPDATE invitations SET expires_at = now() - interval '26 hours' WHERE after_account_id = $1", [d]);
      },
      files: () => sql(`WITH f AS (INSERT INTO files (id, owner_id, kind, upload_key, digest, size)
        VALUES ($1, $2, 'x', 'k', 'h', 1) RETURNING id) INSERT INTO file_bytes SELECT id, '\\x00' FROM f`, [randomUUID(), d]),
      file_days: () => sql("INSERT INTO file_days VALUES ($1, 'x', current_date, 1)", [d]),
    };
    expect(rows[table], `Teach this test to write a row of ${table}, which the map marks "goes"`).toBeDefined();
    await rows[table]!();
  }
  // An account for which only the last stamp is left to set.
  async function ready() {
    const d = await world.people.person();
    await erased(d);
    await hashesGone();
    return d;
  }
  // No kind of file is allowed yet (T-056 B2 comes first), so the two checks go here for the rows to be written.
  const anyFileKind = () => sql(`ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind;
    ALTER TABLE file_days DROP CONSTRAINT IF EXISTS file_days_kind`);

  it.each(COLUMNS)("does not finish while %s.%s names the account", async (table, column) => {
    await anyFileKind();
    await bystanders();
    // F-T-052-1581: two new accounts in the order of their ids; the one under test is the one on the side of `column`.
    const [low, high] = [...await two()].sort((p, q) => (p.accountId < q.accountId ? -1 : 1));
    const [d, other] = column === "account_b" ? [high!, low!] : [low!, high!];
    await erased(d);
    await hashesGone();
    await write(table, column, d.accountId, other.accountId);
    expect(await finish(d)).toBe("waits");
    await sql(`DELETE FROM ${table} WHERE ${column} = $1`, [d.accountId]);
    expect(await finish(d)).toBe("erased");
  });

  it("reaches every table that goes, by a key of its own or through one it cannot outlive", async () => {
    const advice = "give the table a key to accounts(id), or a NOT NULL key to a table that goes and is counted";
    expect(unreached(eraseMap), advice).toEqual([]);
    const lost = { disposition: "goes", reason: "x", emptiedBy: "final", columns: [] } as const;
    expect(unreached({ ...eraseMap, lost })).toEqual(["lost"]);
    // Such a key holds only where its columns cannot be empty.
    for (const [table, entry] of Object.entries(eraseMap).filter(([, e]) => e.disposition === "goes" && !toAccounts(e).length)) {
      const columns = Object.values(entry.foreignKeys!).flatMap(([link]) => link.split(" → ")[0]!.split(", "));
      expect(await sql(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema()
        AND table_name = $1 AND column_name = ANY($2) AND is_nullable = 'YES'`, [table, columns]), advice).toEqual([]);
    }
  });

  // Read whole on purpose, by name, with why it stays small.
  const READ_WHOLE = { "invitations.after_account_id": "a code is deleted a day after it ends" };

  it("finds by an index every column the count asks", async () => {
    // A partial index cannot answer the count, so only a whole one is taken.
    const rows = await sql<{ name: string }>(`SELECT t.relname || '.' || a.attname AS name FROM pg_index i
      JOIN pg_class t ON t.oid = i.indrelid JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = i.indkey[0]
      WHERE t.relnamespace = current_schema()::regnamespace AND i.indisvalid AND i.indpred IS NULL`);
    const led = new Set(rows.map((row) => row.name));
    const asked = [...COLUMNS.map(([table, column]) => `${table}.${column}`), "account_erasures.account_id"];
    expect(asked.filter((name) => !led.has(name)), "index it, with this column first, or name it in READ_WHOLE")
      .toEqual(Object.keys(READ_WHOLE));
  });

  it("finishes only an erased profile, past no writer, and asks inside the statement that stamps", async () => {
    const d = await world.people.person();
    expect(await finish(d)).toBe("not_due");
    await remove(d);
    expect(await finish(d)).toBe("not_due");
    expect(await finishAccountStep(world.pool, newOpaqueId("acct"))).toBe("not_due");
    await profile(d);
    await hashesGone();
    const { x } = await bystanders();
    await transact(world.pool, async (db) => {
      await lockPairKeys(db, [d.accountId, x.accountId], "shared");
      await expect(finish(d)).rejects.toMatchObject({ code: "55P03" });
    });
    const late = justBefore(/SET erased_at/, () => write("sessions", "account_id", d.accountId));
    expect(await finishAccountStep(late, d.accountId)).toBe("waits");
  });

  it.each([["still in its time", "1 day", "erased"], ["just ended", "-1 second", "erased"],
    ["ended 26 hours ago", "-26 hours", "waits"]] as const)("a returning person's code %s: %s", async (_, end, result) => {
    const d = await ready();
    await createInvitation(world.pool, 3600, d.accountId);
    await sql("UPDATE invitations SET expires_at = now() + $2::interval WHERE after_account_id = $1", [d.accountId, end]);
    expect(await finish(d)).toBe(result);
    if (result === "erased") return;
    await deleteExpiredInvitations(world.pool);
    expect(await finish(d)).toBe("erased");
  });

  // F-T-052-1580: a code that ran out long ago holds up its own account only.
  it("finishes an account while a code of another account is overdue", async () => {
    const held = await ready(), free = await ready();
    await createInvitation(world.pool, 3600, held.accountId);
    await sql("UPDATE invitations SET expires_at = now() - interval '26 hours' WHERE after_account_id = $1", [held.accountId]);
    expect(await finish(free)).toBe("erased");
    expect(await finish(held)).toBe("waits");
    await sql("DELETE FROM invitations WHERE after_account_id = $1", [held.accountId]);
  });

  it("names an account as work from the erased profile until it is stamped", async () => {
    const d = await world.people.person();
    const work = async () =>
      (await sql(`SELECT 1 FROM accounts a WHERE id = $1 AND ${accountEraseWorkSql("a")}`, [d.accountId])).length;
    await remove(d);
    expect(await work()).toBe(0);
    await profile(d);
    expect(await work()).toBe(1);
    await hashesGone();
    await finish(d);
    expect(await work()).toBe(0);
  });

  it.each(["closed", "deleted while suspended"])("ends an account that was %s", async (how) => {
    const [d, l] = await two();
    const id = await friends(d, l);
    if (how === "closed") {
      const close = await world.people.closing(d);
      expect((await close()).statusCode).toBe(201);
      await age(d);
    } else {
      expect((await suspend({ pool: world.pool, delivery: new Delivery(undefined) }, "s1", d.accountId,
        { reason: "rules", until: new Date(Date.now() + 86_400_000) })).answer).toBe("done");
      await remove(d);
    }
    await profile(d);
    await pairSteps(id);
    expect(await bare(id)).toBe("deleted");
    await requestsGone(d);
    await hashesGone();
    expect(await finish(d)).toBe("erased");
  });

  it("ends both of a pair, in either order and at once", async () => {
    for (const order of ["first", "second", "at once"]) {
      const [d, e] = await two();
      const id = await friends(d, e);
      for (const who of [d, e]) await erased(who);
      await pairSteps(id);
      await requestsGone(d);
      await hashesGone();
      const both = order === "second" ? [e, d] : [d, e];
      if (order === "at once") {
        expect((await Promise.all([bare(id), bare(id)])).sort()).toEqual(["deleted", "nothing_left"]);
        expect(await Promise.all([finish(d), finish(e)])).toEqual(["erased", "erased"]);
      } else {
        for (const who of both) expect(await finish(who)).toBe("waits");
        expect(await bare(id)).toBe("deleted");
        for (const who of both) expect(await finish(who)).toBe("erased");
      }
    }
  });

  it("twice at once: one stamps, the other finds it done", async () => {
    const d = await ready();
    expect((await Promise.all([finish(d), finish(d)])).sort()).toEqual(["already_done", "erased"]);
  });

  it("ends right after a stop behind every statement", async () => {
    const d = await ready();
    const { stops, result } = await stopped((pool) => finishAccountStep(pool, d.accountId));
    // The last stop is behind the COMMIT: the run after it finds the work done.
    expect(result).toBe("already_done");
    expect(stops).toBeGreaterThan(3);
  });
});
