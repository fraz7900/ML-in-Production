// T-052 F1-F3, F6 review (opus): what the other person sees for each reason before and after the line and the erasing,
// what the loop changes in the whole database, the exact boundary, and a step that is disturbed.
import { newOpaqueId } from "../../projects/yaarian/packages/shared/dist/index.js";
import { buildApp } from "./services/backend/src/app.js";
import { Delivery } from "./services/backend/src/delivery.js";
import { RateLimiter } from "./services/backend/src/limits.js";
import { idleMedia } from "./services/backend/src/pair-lock-harness.js";
import { eraseChatStep } from "./services/backend/src/safety/erase/chat-step.js";
import { createEraseLoop } from "./services/backend/src/safety/erase/loop.js";
import { closeForPerson } from "./services/backend/src/staff/codes.js";
import { ban, lift, suspend } from "./services/backend/src/staff/decide.js";
import { callPeople, type Person } from "./services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "./services/backend/src/test-db.js";

async function world() {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const suite = await isolatedDatabase();
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  const people = callPeople(app, suite.pool);
  const staff = { pool: suite.pool, delivery: new Delivery(undefined) };
  const all = { ...staff, config: suite.config } as never;
  const q = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await suite.pool.query(sql, args)).rows as T[];
  const pair = async (l: Person, d: Person) => {
    const fr = await people.enabled(l, d);
    const msg = newOpaqueId("msg");
    await q("INSERT INTO messages VALUES ($1,$2,$3,'bad words','2026-06-01T10:00:00.123456Z')", [msg, fr, d.accountId]);
    const call = newOpaqueId("call");
    await q(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      VALUES ($1,$2,$3,$4,'ended', now() - interval '2 hours', now() - interval '50 hours')`, [call, fr, d.accountId, l.accountId]);
    return { l, d, fr, msg, call };
  };
  const close = async () => { await app.close(); await suite.close(); };
  return { suite, app, people, staff, all, q, pair, close };
}
type World = Awaited<ReturnType<typeof world>>;
type Pair = Awaited<ReturnType<World["pair"]>>;

const reasons = (w: World): Record<string, (p: Pair) => Promise<unknown>> => {
  const until = new Date(Date.now() + 7 * 86_400_000);
  return {
    blockedByOther: (p) => w.people.block(p.d, p.l),
    deletes: (p) => w.people.send("DELETE", "/v1/account", p.d),
    staffClose: (p) => closeForPerson(w.all, "s1", p.d.accountId),
    samePhone: async (p) => (await w.people.closing(p.d))(),
    suspended: (p) => suspend(w.staff, "s1", p.d.accountId, { reason: "rules", until }),
    banned: (p) => ban(w.staff, "s1", p.d.accountId, { reason: "rules" }),
    deletesWhileSuspended: async (p) => {
      await suspend(w.staff, "s1", p.d.accountId, { reason: "rules", until });
      return w.people.send("DELETE", "/v1/account", p.d);
    },
    deletedThenLifted: async (p) => {
      await suspend(w.staff, "s1", p.d.accountId, { reason: "rules", until });
      await w.people.send("DELETE", "/v1/account", p.d);
      return lift(w.staff, "s1", p.d.accountId);
    },
  };
};

const seenBy = async (w: World, p: Pair) => {
  const ask = async (method: "GET" | "POST" | "PUT", url: string, body?: object) => {
    const r = await w.people.send(method, url, p.l, body);
    const text = r.body.replaceAll(p.d.accountId, "<D>").replaceAll(p.l.accountId, "<L>").replaceAll(p.fr, "<F>")
      .replaceAll(p.msg, "<M>").replaceAll(p.call, "<C>").replaceAll(p.d.handle, "<HD>").replaceAll(p.l.handle, "<HL>")
      .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<T>").replaceAll(/freq_[\w-]+/g, "<R>");
    return `${method} ${url.replaceAll(p.d.accountId, "<D>").replaceAll(p.fr, "<F>").replaceAll(p.call, "<C>")} ${r.statusCode} ${text}`;
  };
  const report = (context: string, extra: object) =>
    ask("POST", "/v1/reports", { targetAccountId: p.d.accountId, context, category: "harassment", ...extra });
  return [
    await ask("GET", "/v1/friendships"), await ask("GET", "/v1/friend-requests"),
    await ask("GET", `/v1/friendships/${p.fr}/messages`),
    await ask("POST", `/v1/friendships/${p.fr}/messages`, { friendshipId: p.fr, text: "hello?" }),
    await ask("GET", `/v1/profiles/${p.d.accountId}`), await ask("GET", "/v1/discovery"),
    await ask("GET", `/v1/calls/${p.call}`), await ask("GET", "/v1/talk-requests"),
    await ask("POST", "/v1/calls", { friendshipId: p.fr }),
    await ask("PUT", `/v1/friendships/${p.fr}/call-consent`, { friendshipId: p.fr, enabled: false }),
    await ask("POST", "/v1/friend-requests", { to: p.d.accountId, introPromptId: "new_here" }),
    await report("chat", { messageId: p.msg }), await report("call", { callId: p.call }), await report("profile", {}),
  ];
};

describe("the other person", () => {
  it("gets the same answers for every reason at 47 h, at 49 h and after the erasing, and nothing else changes", async () => {
    const w = await world();
    try {
      const pairs: Record<string, Pair> = {};
      for (const name of [...Object.keys(reasons(w)), "open"]) pairs[name] = await w.pair(await w.people.person(), await w.people.person());
      for (const [name, end] of Object.entries(reasons(w))) await end(pairs[name]!);
      await w.q(`UPDATE friendships SET removed_at=removed_at-interval $$49h$$;
      ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at;
      UPDATE accounts SET closed_at=closed_at-interval $$49h$$, barred_at=barred_at-interval $$49h$$;
      ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at;
      UPDATE account_erasures SET asked_at=asked_at-interval $$49h$$`);
      const say = async (when: string) => {
        const base = await seenBy(w, pairs.blockedByOther!);
        const odd: string[] = [];
        for (const name of Object.keys(reasons(w))) {
          const seen = await seenBy(w, pairs[name]!);
          seen.forEach((row, at) => { if (row !== base[at]) odd.push(`${name}: ${row} | block: ${base[at]}`); });
        }
        console.log(`SEEN ${when}\n  ${base.map((row) => row.slice(0, 130)).join("\n  ")}\n  DIFFERENT: ${JSON.stringify(odd, null, 1)}`);
        return odd;
      };
      await w.q("UPDATE erase_line SET line = clock_timestamp() - interval '50 hours'");
      const at47 = await say("47h");
      await w.q("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
      const at49 = await say("49h");

      const tables = (await w.q<{ t: string }>("SELECT tablename AS t FROM pg_tables WHERE schemaname = current_schema()")).map((r) => r.t);
      const dump = async () => new Map((await Promise.all(tables.map(async (t) =>
        (await w.q<{ row: string }>(`SELECT to_jsonb(x)::text AS row FROM ${t} x`)).map((r) => [`${t} ${r.row}`, t] as const)))).flat());
      const before = await dump();
      const live = await w.q<{ id: string }>("SELECT id FROM friendships");
      for (const { id } of live) for (let i = 0; i < 3; i++) await eraseChatStep(w.suite.pool, id);
      const after = await dump();
      const gone = [...before.keys()].filter((k) => !after.has(k)).map((k) => k.split(" ")[0]);
      const come = [...after.keys()].filter((k) => !before.has(k)).map((k) => k.split(" ")[0]);
      const erased = (await w.q<{ id: string }>("SELECT id FROM friendships WHERE chat_erased_at IS NOT NULL")).map((r) => r.id);
      const names = Object.entries(pairs).filter(([, p]) => erased.includes(p.fr)).map(([n]) => n);
      const count = (list: (string | undefined)[]) => Object.fromEntries([...new Set(list)].map((t) => [t, list.filter((x) => x === t).length]));
      console.log("ERASED", names, "ROWS GONE", count(gone), "ROWS NEW", count(come));
      const reports = await w.q("SELECT count(*)::int AS n, count(evidence_text)::int AS copies FROM reports WHERE message_id IS NOT NULL");
      console.log("REPORTS WITH A MESSAGE", JSON.stringify(reports));
      const later = await say("after erasing");
      expect(names.sort()).toEqual(["blockedByOther", "deletedThenLifted", "deletes", "deletesWhileSuspended", "samePhone", "staffClose"]);
      expect.soft(at47).toEqual([]);
      expect.soft(at49).toEqual([]);
      expect.soft(later).toEqual([]);
    } finally { await w.close(); }
  });
});

describe("boundary and disturbance", () => {
  it("at the line itself: reportable and kept; a microsecond before it: refused and erased", async () => {
    const w = await world();
    try {
      const p = await w.pair(await w.people.person(), await w.people.person());
      await w.people.block(p.d, p.l);
      const report = (extra: object, context: string) => w.people.send("POST", "/v1/reports", p.l,
        { targetAccountId: p.d.accountId, context, category: "harassment", ...extra });
      const both = async () => [(await report({ messageId: p.msg }, "chat")).statusCode, (await report({ callId: p.call }, "call")).statusCode];
      await w.q("UPDATE erase_line SET line = '2026-12-20T10:00:00.123456Z'");
      await w.q("UPDATE friendships SET removed_at = '2026-12-20T10:00:00.123456Z' WHERE id = $1", [p.fr]);
      expect(await both()).toEqual([204, 204]);
      expect((await eraseChatStep(w.suite.pool, p.fr)).status).toBe("not_due");
      await w.q("UPDATE friendships SET removed_at = '2026-12-20T10:00:00.123455Z' WHERE id = $1", [p.fr]);
      expect(await both()).toEqual([404, 404]);
      expect((await eraseChatStep(w.suite.pool, p.fr)).status).toBe("deleted_batch");
    } finally { await w.close(); }
  });

  it("a real report that has read its message keeps the copy although all is erased before it is stored", async () => {
    const w = await world();
    try {
      const p = await w.pair(await w.people.person(), await w.people.person());
      await w.people.block(p.d, p.l);
      await w.q("UPDATE friendships SET removed_at=now()-interval $$49h$$; UPDATE erase_line SET line=now()-interval $$50h$$"); const reply = await w.people.whileHeld((db) => db.query("LOCK TABLE reports IN SHARE MODE"),
        () => w.people.send("POST", "/v1/reports", p.l, { targetAccountId: p.d.accountId, context: "chat", category: "harassment", messageId: p.msg }),
        async () => {
          await w.q("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
          await eraseChatStep(w.suite.pool, p.fr);
          expect((await eraseChatStep(w.suite.pool, p.fr)).status).toBe("erased");
        });
      expect(reply.statusCode).toBe(204);
      expect(await w.q("SELECT evidence_text, evidence_sent_at::text AS at FROM reports"))
        .toEqual([{ evidence_text: "bad words", at: expect.stringContaining("10:00:00.123456") }]);
    } finally { await w.close(); }
  });

  it("a COMMIT that fails and a statement past its budget leave everything, the word is said, the next pair is erased", async () => {
    const w = await world();
    try {
      const words: string[] = [];
      const [slow, bad, good] = [await w.pair(await w.people.person(), await w.people.person()),
        await w.pair(await w.people.person(), await w.people.person()), await w.pair(await w.people.person(), await w.people.person())];
      for (const p of [slow, bad, good]) await w.people.block(p.d, p.l);
      await w.q(`UPDATE friendships SET removed_at = clock_timestamp() - interval '55 hours' WHERE id = ANY($1)`, [[slow.fr, bad.fr]]);
      await w.q(`UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1`, [good.fr]);
      await w.q(`CREATE FUNCTION probe() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF OLD.friendship_id = '${slow.fr}' THEN PERFORM pg_sleep(3); END IF;
        IF TG_WHEN = 'AFTER' AND OLD.friendship_id = '${bad.fr}' THEN RAISE EXCEPTION 'commit fails'; END IF; RETURN OLD; END $$`);
      await w.q("CREATE TRIGGER probe_slow BEFORE DELETE ON messages FOR EACH ROW EXECUTE FUNCTION probe()");
      await w.q("CREATE CONSTRAINT TRIGGER probe_commit AFTER DELETE ON messages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION probe()");
      const loop = createEraseLoop({ pool: w.suite.pool, mode: "chats", warn: (word) => words.push(word) });
      const started = performance.now();
      await loop.tick();
      const took = Math.round(performance.now() - started);
      const left = async (p: Pair) => (await w.q<{ n: number }>("SELECT count(*)::int AS n FROM messages WHERE friendship_id = $1", [p.fr]))[0]!.n;
      expect([await left(slow), await left(bad), await left(good)]).toEqual([3, 3, 0]);
      expect(words).toEqual(["erase_failed"]);
      await w.q("DROP TRIGGER probe_slow ON messages");
      await w.q("DROP TRIGGER probe_commit ON messages");
      await loop.tick();
      await loop.close();
      expect([await left(slow), await left(bad)]).toEqual([0, 0]);
      console.log("DISTURBED minute took ms:", took);
    } finally { await w.close(); }
  });
});
