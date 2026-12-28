import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { reconcileAcceptedCalls } from "./calls/routes.js";
import { lockPairKeys } from "./db.js";
import { idleMedia } from "./pair-lock-harness.js";
import { callPeople, type Person } from "./test-call-ends.js";
import { isolatedDatabase } from "./test-db.js";

const routes = ["chat GET", "chat POST", "v1 GET", "v1 PUT", "v2 GET", "v2 PUT", "v2 confirm",
  "v3 GET", "v3 PUT", "v3 confirm", "call create"] as const;
type Route = typeof routes[number];
const say = (label: string, data: unknown) => console.log(`PROBE: ${label} ${typeof data === "string" ? data : JSON.stringify(data)}`);
const missing = '404 {"error":"not_found"}';
const wire = (reply: { statusCode: number; body: string }) => `${reply.statusCode} ${reply.body}`;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

describe("review probes", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const lines: string[] = [];
  beforeEach(async () => {
    lines.length = 0;
    suite = await isolatedDatabase();
    suite.pool.options.max = 30; // the race probe has 12 requests at once; a request must wait for locks only
    app = buildApp({ ...suite, media: idleMedia, log: (line: string) => { lines.push(line); }, config: {
      ...suite.config, CONSENT_V3_ENABLED: true, FRIEND_CALLS_ENABLED: true, CALL_RING_TIMEOUT_SECONDS: 60 } });
    people = callPeople(app, suite.pool);
  });
  afterEach(async () => { try { await app?.close(); } finally { await suite?.close(); } });

  const ask = (route: Route, who: Person, friendshipId: string, enabled = true) => {
    const headers = { authorization: `Bearer ${who.sessionToken}`, "consent-writer": randomUUID() };
    if (route === "call create") return app.inject({ method: "POST", url: "/v1/calls", headers, payload: { friendshipId } });
    const [version, verb] = route.split(" ");
    const chat = version === "chat", confirm = verb === "confirm";
    const method = verb === "GET" ? "GET" : confirm || chat ? "POST" : "PUT";
    const url = `/${chat ? "v1" : version}/friendships/${friendshipId}/${chat ? "messages" : "call-consent"}${confirm ? "/confirm" : ""}`;
    const update = { friendshipId, enabled };
    const payload = confirm ? { receipt: `cr1_${"a".repeat(341)}A` } : chat ? { friendshipId, text: "hello" }
      : version === "v3" ? { ...update, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 } : update;
    return app.inject({ method, url, headers, ...(method === "GET" ? {} : { payload }) });
  };
  const pair = async () => {
    const viewer = await people.person(), peer = await people.person();
    return { viewer, peer, id: await people.enabled(viewer, peer), accounts: [viewer.accountId, peer.accountId] };
  };
  const sql = (text: string, values: unknown[] = []) => suite.pool.query(text, values);
  const count = async (id: string) => (await sql(`SELECT (SELECT count(*) FROM messages WHERE friendship_id = $1)::int AS messages,
    (SELECT count(*) FROM calls WHERE friendship_id = $1)::int AS calls, (SELECT count(*) FROM consents WHERE friendship_id = $1)::int AS consents,
    (SELECT count(*) FROM consent_ops WHERE friendship_id = $1)::int AS ops, (SELECT sum(own_version) FROM consent_owners WHERE friendship_id = $1)::int AS versions,
    (SELECT sum(write_stamp) FROM consent_owners WHERE friendship_id = $1)::int AS stamps`, [id])).rows[0];

  it("P1 status, body and headers are one reply for every refusal", async () => {
    const open = await pair(), blockedBy = await pair(), blocker = await pair(), ended = await pair(), closed = await pair(),
      suspended = await pair(), banned = await pair(), own = await pair();
    await people.block(blockedBy.peer, blockedBy.viewer);
    await people.block(blocker.viewer, blocker.peer);
    await sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [ended.id]);
    await people.send("DELETE", "/v1/account", closed.peer);
    await sql("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [suspended.peer.accountId]);
    await sql("UPDATE accounts SET status = 'banned', status_reason = 'rules' WHERE id = $1", [banned.peer.accountId]);
    await sql("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [own.viewer.accountId]);
    const cases = [["unknown", open.viewer, newOpaqueId("fshp")], ["stranger", await people.person(), open.id],
      ["blocked by them", blockedBy.viewer, blockedBy.id], ["blocked by me", blocker.viewer, blocker.id], ["ended", ended.viewer, ended.id],
      ["closed", closed.viewer, closed.id], ["suspended", suspended.viewer, suspended.id], ["banned", banned.viewer, banned.id],
      ["own suspended", own.viewer, own.id]] as const;
    const seen = new Map<string, string[]>();
    for (const route of routes) {
      const replies = await Promise.all(cases.map(async ([name, who, id]) => {
        const started = performance.now();
        const reply = await ask(route, who, id);
        const { date: _date, ...headers } = reply.headers;
        return { name, ms: performance.now() - started, key: `${wire(reply)} ${JSON.stringify(headers)}` };
      }));
      for (const { name, ms, key } of replies) {
        const label = `${route.slice(0, 2) === "v3" ? "v3" : "other"} ${key}`;
        seen.set(label, [...(seen.get(label) ?? []), `${route}/${name}`]);
        if (route.startsWith("v3") && name !== "own suspended") expect(ms, `${route} ${name}`).toBeGreaterThan(1950);
      }
      expect(new Set(replies.filter(({ name }) => name !== "own suspended").map(({ key }) => key)).size, route).toBe(1);
    }
    for (const [key, names] of seen) say("P1", `${key} <- ${names.length}: ${names.length > 12 ? "..." : names.join(", ")}`);
  });

  const events = {
    end: (id: string, _peer: string, _me: string) => [["UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [id]]],
    block: (_id: string, peer: string, me: string) => [["INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [peer, me]]],
    suspendOther: (_id: string, peer: string) => [["UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [peer]]],
    suspendMe: (_id: string, _peer: string, me: string) => [["UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [me]]],
  } as const;
  it.each(Object.keys(events) as Array<keyof typeof events>)("P2 %s while the request waits refuses and writes nothing", async (event) => {
    for (const route of routes) {
      const { viewer, peer, id, accounts } = await pair();
      const before = await count(id);
      let act: () => Promise<void> = async () => { throw Error("not held"); };
      const reply = await people.whileHeld(async (db) => {
        await lockPairKeys(db as Parameters<typeof lockPairKeys>[0], accounts, "exclusive");
        act = async () => { for (const [text, values] of events[event](id, peer.accountId, viewer.accountId)) await db.query(text as string, values as unknown[]); };
      }, () => ask(route, viewer, id, false), () => act());
      expect(wire(reply), `${route} ${event}`).toBe(event === "suspendMe" ? '403 {"error":"suspended"}' : missing);
      expect(await count(id), `${route} ${event}`).toEqual(before);
    }
  });

  it("P4 the loop passes a call that vanishes in the wait and still throws a real fault", async () => {
    const overdue = (retry: string) => async () => {
      const call = await people.practiceCall({ plannedEndAt: new Date(Date.now() - 2_000), createdAt: new Date(Date.now() - 120_000), acceptedAt: new Date(Date.now() - 90_000) });
      await sql(`UPDATE calls SET room_retry_at = clock_timestamp() - interval '${retry}' WHERE id = $1`, [call.id]);
      return call;
    };
    const gone = await overdue("9 minutes")(), good = await overdue("1 minute")();
    const services = { pool: suite.pool, config: suite.config, media: idleMedia, warnRoomCleanup: () => undefined,
      delivery: { event: () => undefined, standard: () => undefined, voip: () => undefined } } as never;
    const loop = await people.whileHeld(async (db) => {
      await lockPairKeys(db as Parameters<typeof lockPairKeys>[0], [gone.caller.accountId, gone.callee.accountId], "exclusive");
      await db.query("DELETE FROM calls WHERE id = $1", [gone.id]);
    }, () => reconcileAcceptedCalls(services).then(() => "done", (error: Error) => `threw ${error.name} ${error.message}`));
    const state = (await sql("SELECT state FROM calls WHERE id = $1", [good.id])).rows[0]?.state;
    say("P4 vanished first, good second", { loop, state });
    const bad = await overdue("9 minutes")();
    const broken = Object.assign(Object.create(services as object), { pool: { ...suite.pool, query: suite.pool.query.bind(suite.pool),
      connect: async () => { throw new Error("real fault"); } } }) as never;
    const fault = await reconcileAcceptedCalls(broken).then(() => "done", (error: Error) => `threw ${error.message}`);
    say("P4 real fault", { fault, bad: bad.id.length > 0 });
    expect.soft(loop).toBe("done");
    expect.soft(state).toBe("ended");
    expect.soft(fault).toBe("threw real fault");
  });

  it("P5 a consent row that is missing on an OPEN pair: reply and log", async () => {
    const results: Record<string, unknown> = {};
    for (const [table, list] of [["consent_owners", ["v3 GET", "v3 PUT", "v3 confirm", "v1 GET", "v1 PUT", "v2 confirm"]], ["pair_notice", ["v1 PUT", "v2 PUT"]]] as const) {
      for (const route of list) {
        const { viewer, id } = await pair();
        if (table === "pair_notice") await sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, viewer.accountId]);
        await sql(`DELETE FROM ${table} WHERE friendship_id = $1`, [id]);
        lines.length = 0;
        const reply = wire(await ask(route, viewer, id));
        results[`${table} ${route}`] = `${reply} | log ${lines.filter((line) => line.includes("friendships")).map((line) => {
          const { level, status, error } = JSON.parse(line) as Record<string, unknown>;
          return `${level} ${status} ${error}`;
        }).join(";")}`;
      }
    }
    for (const [key, value] of Object.entries(results)) say("P5", `${key} -> ${value}`);
  });

  it("P6 legacy PUT, v3, create, chat and a block race on one pair", async () => {
    const deadlocks = async () => Number((await sql("SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()")).rows[0]?.deadlocks);
    const before = await deadlocks();
    const seen = new Map<string, number>();
    // Who holds a waiter up for more than 1.2 s: the waiter's statement, and its blockers' state and last statement.
    const sampler = setInterval(() => {
      void sql(`SELECT left(regexp_replace(w.query, '\\s+', ' ', 'g'), 90) AS waiter, b.state, b.wait_event_type || ':' || b.wait_event AS event,
        round(extract(epoch FROM clock_timestamp() - b.xact_start)::numeric, 1)::text AS held, left(regexp_replace(b.query, '\\s+', ' ', 'g'), 140) AS blocker
        FROM pg_stat_activity w JOIN pg_stat_activity b ON b.pid = ANY(pg_blocking_pids(w.pid))
        WHERE w.application_name = current_setting('application_name') AND clock_timestamp() - w.query_start > interval '1.2 seconds'`)
        .then(({ rows }) => { for (const row of rows) say("P6 wait", row); }, () => undefined);
    }, 300);
    for (let round = 0; round < 15; round++) {
      const { viewer, peer, id } = await pair();
      const jitter = () => new Promise((resolve) => setTimeout(resolve, Math.random() * 25));
      const work: Array<[string, () => PromiseLike<{ statusCode: number; body: string }>]> = [
        ["v1 PUT", () => ask("v1 PUT", viewer, id, false)], ["v1 PUT", () => ask("v1 PUT", peer, id, true)], ["v2 PUT", () => ask("v2 PUT", peer, id, false)],
        ["v3 PUT", () => ask("v3 PUT", viewer, id, true)], ["v3 PUT", () => ask("v3 PUT", peer, id, false)], ["v3 GET", () => ask("v3 GET", peer, id)],
        ["v3 confirm", () => ask("v3 confirm", viewer, id)], ["create", () => ask("call create", viewer, id)], ["create", () => ask("call create", peer, id)],
        ["chat", () => ask("chat POST", viewer, id)], ["v1 GET", () => ask("v1 GET", viewer, id)], ["block", () => people.block(peer, viewer)]];
      const replies = await Promise.all(work.map(async ([name, run]) => {
        await jitter();
        const at = performance.now(), out = wire(await run());
        if (out.startsWith("5")) say("P6 5xx", { name, out, ms: Math.round(performance.now() - at), round });
        return [name, out] as const;
      }));
      for (const [name, reply] of replies) {
        const key = `${name} ${reply.startsWith("2") ? reply.slice(0, 3) : reply}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
      const rest = (await sql(`SELECT removed_at IS NOT NULL AS removed, (SELECT count(*) FROM consents WHERE friendship_id = $1)::int AS consents,
        (SELECT count(*) FROM calls WHERE friendship_id = $1 AND state IN ('ringing','accepted'))::int AS live FROM friendships WHERE id = $1`, [id])).rows[0];
      expect(rest, `round ${round}`).toEqual({ removed: true, consents: 0, live: 0 });
    }
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    clearInterval(sampler);
    say("P6", Object.fromEntries([...seen].sort()));
    say("P6 deadlocks", (await deadlocks()) - before);
    expect([...seen.keys()].filter((key) => / 5\d\d /.test(key))).toEqual([]);
  }, 120_000);

  it("P7 actions and the token when the call vanishes in the wait", async () => {
    for (const [state, name] of [["ringing", "accept"], ["ringing", "decline"], ["ringing", "cancel"], ["accepted", "end"], ["accepted", "token"], ["accepted", "accept"]] as const) {
      const { id, caller, callee } = await people.friendCall(state);
      const who = name === "cancel" ? caller : callee;
      const reply = await people.whileHeld(async (db) => {
        await lockPairKeys(db as Parameters<typeof lockPairKeys>[0], [caller.accountId, callee.accountId], "exclusive");
        for (const table of ["room_provisioning", "room_cleanup", "call_participants"]) await db.query(`DELETE FROM ${table} WHERE call_id = $1`, [id]);
        await db.query("DELETE FROM calls WHERE id = $1", [id]);
      }, () => name === "token" ? people.send("POST", `/v1/calls/${id}/token`, who) : people.action(who, id, name)).catch((error: Error) => ({ statusCode: 0, body: error.message }));
      say("P7", `${state} ${name} -> ${wire(reply)}`);
    }
  });

  it("P8 accept whose call vanishes while the ACCEPT waits, with the ring's own delivery done first", async () => {
    for (const settle of [false, true]) {
      const { id, caller, callee } = await people.friendCall("ringing");
      if (settle) await new Promise((resolve) => setTimeout(resolve, 700));
      const waiters: string[] = [];
      let from = 0;
      const reply = await people.whileHeld(async (db) => {
        await lockPairKeys(db as Parameters<typeof lockPairKeys>[0], [caller.accountId, callee.accountId], "exclusive");
        await db.query("DELETE FROM calls WHERE id = $1", [id]);
        if (!settle) await new Promise((resolve) => setTimeout(resolve, 100));
        const { rows } = await sql("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND application_name = current_setting('application_name')");
        from = rows[0]?.n;
      }, () => people.action(callee, id, "accept"), async () => { waiters.push("seen"); });
      say("P8", { settle, waitersBeforeTheAcceptWasSent: from, reply: wire(reply) });
      if (settle) expect(wire(reply)).toBe(missing);
    }
  });

  it("P3 time of an ended pair against an unknown id and a stranger, in turn", async () => {
    const open = await pair(), ended = await pair(), stranger = await people.person();
    await sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [ended.id]);
    const table: Record<string, Record<string, string>> = {};
    for (const route of ["chat GET", "v1 GET", "v1 PUT", "v2 GET"] as const) {
      const times: Record<string, number[]> = { unknown: [], stranger: [], ended: [], unknownAgain: [] };
      for (let turn = 0; turn < 170; turn++) {
        const cases = [["unknown", ended.viewer, newOpaqueId("fshp")], ["stranger", stranger, open.id], ["ended", ended.viewer, ended.id], ["unknownAgain", ended.viewer, newOpaqueId("fshp")]] as const;
        for (let at = 0; at < cases.length; at++) {
          const [name, who, id] = cases[(at + turn) % cases.length]!;
          const started = performance.now();
          const reply = await ask(route, who, id);
          if (turn >= 20) times[name]!.push(performance.now() - started);
          expect(reply.statusCode).toBe(404);
        }
      }
      table[route] = Object.fromEntries(Object.entries(times).map(([name, values]) => [name, `${median(values).toFixed(2)} ms`]));
    }
    for (const [route, values] of Object.entries(table)) say(`P3 ${route}`, values);
  }, 120_000);
});
