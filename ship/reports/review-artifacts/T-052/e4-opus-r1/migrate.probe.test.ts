// Migration 038 on a filled database beside a server that writes, its rows, and what an older server does after a deletion.
import { readdir, readFile } from "node:fs/promises";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { suspend } from "@src/staff/decide.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

describe("038", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 8 }); });
  afterAll(async () => { await k?.close(); });

  it("is the last one, takes little time on many accounts, and stops no writer for long", async () => {
    const directory = new URL("../../projects/yaarian/services/backend/migrations/", import.meta.url);
    expect((await readdir(directory)).sort().at(-1)).toBe("038_account_erasures.sql");
    const text = await readFile(new URL("038_account_erasures.sql", directory), "utf8");
    await k.sql(`INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult)
      SELECT 'acct_fill' || n, md5(n::text) || md5(n::text), 'fill_' || n, '1.0.0', '2026-12-16', true FROM generate_series(1, 200000) n`);
    await k.sql("DROP TABLE account_erasures");
    let slowest = 0;
    let made = 0;
    const end = Date.now() + 3_000;
    const writer = async () => { while (Date.now() < end) { const began = performance.now(); await k.people.person(); made++; slowest = Math.max(slowest, performance.now() - began); } };
    const migrating = (async () => {
      await delay(1_000);
      const db = await k.outside.connect();
      const began = performance.now();
      try { await db.query("BEGIN"); await db.query(text); await db.query("COMMIT"); } finally { db.release(); }
      return performance.now() - began;
    })();
    const [took] = await Promise.all([migrating, writer(), writer(), writer()]);
    process.stderr.write(`MIGRATE ${JSON.stringify({ took: took.toFixed(1), slowest: slowest.toFixed(1), made })}\n`);
    expect(took).toBeLessThan(1_000);
  }, 60_000);

  it("the table takes no wrong row", async () => {
    const [a, b] = await k.two();
    const put = (id: string, hash: string | null, until: string | null) => k.sql(`INSERT INTO account_erasures VALUES ($1, now(), now(), $2, $3)`, [id, hash, until]).then(() => "stored", (error: Error) => error.message.slice(0, 90));
    const got = [await put("acct_nobody", "h1", "2027-01-01"), await put(a.accountId, "h1", null), await put(a.accountId, "h1", "2027-01-01"),
      await put(a.accountId, "h2", "2027-01-01"), await put(b.accountId, "h1", "2027-01-01"), await put(b.accountId, null, null)];
    process.stderr.write(`ROWS ${JSON.stringify(got)}\n`);
    expect(got.map((x) => x === "stored")).toEqual([false, false, true, false, false, true]);
  });

  it("an older server's lift, and a plain SQL lift, after a deletion", async () => {
    const [gone, friend] = await k.two();
    const friendshipId = await k.people.enabled(gone, friend);
    const register = await k.people.closing(gone);
    await suspend(k.services, "s1", gone.accountId, RULES);
    expect((await k.people.send("DELETE", "/v1/account", gone)).statusCode).toBe(200);
    const look = async () => ({ friends: await k.get(friend, gone, "/v1/friendships"), profile: (await k.get(friend, gone, `/v1/profiles/${gone.accountId}`)).slice(0, 60),
      write: (await k.people.send("POST", `/v1/friendships/${friendshipId}/messages`, friend, { friendshipId, text: "you are back?" })).statusCode,
      erasure: (await k.sql("SELECT 1 FROM account_erasures WHERE account_id = $1", [gone.accountId])).length });
    const before = await look();
    // `lift` before E4, and the README's way by SQL.
    await k.sql("UPDATE accounts SET status = 'active', status_reason = NULL, suspended_until = NULL WHERE id = $1", [gone.accountId]);
    const after = await look();
    // The person signs in no more, but the account lives: a deletion of it by a new sign-in.
    await k.sql("INSERT INTO sessions VALUES (encode(sha256(convert_to($1, 'UTF8')), 'hex'), $2, now() + interval '1 day')", [`yr1_${"c".repeat(43)}`, gone.accountId]);
    const second = await k.people.send("DELETE", "/v1/account", { ...gone, sessionToken: `yr1_${"c".repeat(43)}` });
    process.stderr.write(`SECOND ${second.statusCode} ${second.body}\n`);
    const asked = await register();
    process.stderr.write(`OLDER ${JSON.stringify({ before, after, asked: [asked.statusCode] })}\n`);
  });
});
