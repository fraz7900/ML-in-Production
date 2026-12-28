import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { lockPairKeys } from "./db.js";
import { idleMedia } from "./pair-lock-harness.js";
import { callPeople, type Person } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const missing = [404, '{"error":"not_found"}'];
const wire = (reply: { statusCode: number; body: string }) => [reply.statusCode, reply.body];
const seen = (name: string, value: unknown) => process.stderr.write(`SEEN: ${name} ${JSON.stringify(value)}\n`);
const consentRoutes = ["v1 GET", "v1 ON", "v1 OFF", "v2 GET", "v2 ON", "v2 OFF", "v2 confirm", "v3 GET", "v3 ON", "v3 OFF", "v3 confirm"] as const;
const routes = ["chat GET", "chat POST", ...consentRoutes, "call create"] as const;
type Route = typeof routes[number];
const ends = ["ended", "consent erased", "all erased"] as const;
type End = typeof ends[number];

describe.skipIf(skipDbTests)("review probes", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const rings = new Set<string>();
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, media: idleMedia,
      push: { standard: () => undefined, voip: (_account, payload) => { rings.add(payload.callId); } },
      config: { ...suite.config, CONSENT_V3_ENABLED: true, FRIEND_CALLS_ENABLED: true, CALL_RING_TIMEOUT_SECONDS: 60 } });
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

  const writers = new Map<string, string>();
  const headersOf = (who: Person) => {
    if (!writers.has(who.accountId)) writers.set(who.accountId, randomUUID());
    return { authorization: `Bearer ${who.sessionToken}`, "consent-writer": writers.get(who.accountId)! };
  };
  const ask = (route: Route, who: Person, friendshipId: string, receipt = `cr1_${"a".repeat(341)}A`) => {
    const headers = headersOf(who);
    if (route === "call create") return app.inject({ method: "POST", url: "/v1/calls", headers, payload: { friendshipId } });
    const [version, verb] = route.split(" ");
    if (version === "chat") {
      const url = `/v1/friendships/${friendshipId}/messages`;
      return verb === "GET" ? app.inject({ method: "GET", url, headers }) : app.inject({ method: "POST", url, headers, payload: { friendshipId, text: "hello" } });
    }
    const url = `/${version}/friendships/${friendshipId}/call-consent`;
    if (verb === "GET") return app.inject({ method: "GET", url, headers });
    if (verb === "confirm") return app.inject({ method: "POST", url: `${url}/confirm`, headers, payload: { receipt } });
    const update = { friendshipId, enabled: verb === "ON" };
    return app.inject({ method: "PUT", url, headers, payload: version === "v3"
      ? { ...update, writer: headers["consent-writer"], op: randomUUID(), writeSeq: 1, base: 0, era: 1 } : update });
  };
  const pair = async () => {
    const [viewer, peer] = [await people.person(), await people.person()];
    return { viewer, peer, id: await people.enabled(viewer, peer), accounts: [viewer.accountId, peer.accountId] };
  };
  const receiptFor = async (route: Route, who: Person, id: string) => {
    if (!route.endsWith("confirm")) return undefined;
    const reply = await ask(route.startsWith("v2") ? "v2 GET" : "v3 GET", who, id);
    const body = reply.json<{ receipt?: string; offer?: { receipt: string } }>();
    const receipt = body.receipt ?? body.offer?.receipt;
    if (!receipt) throw new Error(`no receipt: ${reply.body}`);
    return receipt;
  };
  const end = async (db: Pick<PoolClient, "query">, id: string, how: End) => {
    await db.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '49 hours' WHERE id = $1", [id]);
    if (how === "ended") return;
    for (const table of ["consent_ops", "consent_writers", "consents", "consent_owners", "pair_notice"]) {
      await db.query(`DELETE FROM ${table} WHERE friendship_id = $1`, [id]);
    }
    if (how === "consent erased") return;
    await db.query("DELETE FROM messages WHERE friendship_id = $1", [id]);
    await db.query("DELETE FROM friendships WHERE id = $1", [id]);
  };
  const pidOf = async (db: PoolClient) => (await db.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
  // Whoever of this suite waits on `pid`: its statement.
  const waiters = async (pid: number) => (await suite.pool.query<{ pid: number; query: string }>(
    `SELECT pid, query FROM pg_stat_activity WHERE application_name = current_setting('application_name')
       AND $1 = ANY(pg_blocking_pids(pid)) ORDER BY pid`, [pid])).rows;
  const waitFor = async (pid: number, fragment: string) => {
    for (let tries = 0; tries < 400; tries++) {
      const found = (await waiters(pid)).find(({ query }) => query.replaceAll(/\s+/g, " ").includes(fragment));
      if (found) return found;
      await delay(5);
    }
    throw new Error(`nobody waits on ${pid} for ${fragment}: ${JSON.stringify(await waiters(pid))}`);
  };
  const connection = async <T>(work: (db: PoolClient) => Promise<T>): Promise<T> => {
    const db = await suite.pool.connect();
    try { await db.query("BEGIN"); return await work(db); } finally { await db.query("ROLLBACK"); db.release(); }
  };

  // P1: the pair ends or is erased while the request waits for the pair key (real key, taken by the "job").
  it.each(routes.flatMap((route) => ends.map((how) => [route, how] as const)))("P1 pair key: %s, %s", async (route, how) => {
    const { viewer, id, accounts } = await pair();
    const receipt = await receiptFor(route, viewer, id);
    const reply = await connection(async (job) => {
      await lockPairKeys(job, accounts, "exclusive");
      const running = ask(route, viewer, id, receipt).then(wire);
      await waitFor(await pidOf(job), "pg_advisory_xact_lock");
      await end(job, id, how);
      await job.query("COMMIT");
      return running;
    });
    expect(reply, `${route}, ${how}`).toEqual(missing);
  });

  // P1b: the same by the real block route (it takes the key itself): the request waits behind an exclusive holder, and so does the block.
  it.each(routes)("P1b block queued before the request: %s", async (route) => {
    const { viewer, peer, id, accounts } = await pair();
    const receipt = await receiptFor(route, viewer, id);
    const [blocked, reply] = await connection(async (holder) => {
      await lockPairKeys(holder, accounts, "shared");
      const pid = await pidOf(holder);
      const block = people.block(peer, viewer).then((r) => r.statusCode);
      const blockWaits = await waitFor(pid, "pg_advisory_xact_lock($1, $2)");
      const running = ask(route, viewer, id, receipt).then(wire);
      await waitFor(blockWaits.pid, "pg_advisory_xact_lock");
      await holder.query("COMMIT");
      return Promise.all([block, running]);
    });
    expect([blocked, reply]).toEqual([204, missing]);
  });

  // P2: the wait before the keys: the era row. The pair is erased meanwhile.
  it.each(consentRoutes.filter((route) => route !== "v1 GET" && route !== "v2 GET").flatMap((route) => ends.map((how) => [route, how] as const)))(
    "P2 era row: %s, %s", async (route, how) => {
      const { viewer, id } = await pair();
      const receipt = await receiptFor(route, viewer, id);
      const reply = await connection(async (barrier) => {
        await barrier.query("SELECT 1 FROM consent_era FOR UPDATE");
        const running = ask(route, viewer, id, receipt).then(wire);
        await waitFor(await pidOf(barrier), "consent_era");
        await end(suite.pool as unknown as PoolClient, id, how);
        await barrier.query("COMMIT");
        return running;
      });
      expect(reply, `${route}, ${how}`).toEqual(missing);
    });

  // P3: every row wait UNDER the pair key. The job asks for the exclusive key meanwhile: it must wait for the request, so the row
  // that consentRow reads cannot go away. Then the job runs, and the next request gets 404.
  const underKey: Array<[Route, string, string]> = [
    ["v3 GET", "SELECT 1 FROM consent_owners WHERE friendship_id = $1 FOR UPDATE", "FROM consent_owners"],
    ["v3 ON", "SELECT 1 FROM consent_owners WHERE friendship_id = $1 FOR UPDATE", "FROM consent_owners"],
    ["v3 OFF", "SELECT 1 FROM consent_owners WHERE friendship_id = $1 FOR UPDATE", "FROM consent_owners"],
    ["v3 confirm", "SELECT 1 FROM consent_owners WHERE friendship_id = $1 FOR UPDATE", "FROM consent_owners"],
    ["v3 GET", "SELECT 1 FROM consent_writers WHERE friendship_id = $1 FOR UPDATE", "FROM consent_writers"],
    ["v3 ON", "SELECT 1 FROM consent_writers WHERE friendship_id = $1 FOR UPDATE", "FROM consent_writers"],
    ["v1 ON", "SELECT 1 FROM pair_notice WHERE friendship_id = $1 FOR UPDATE", "FROM pair_notice"],
    ["v2 ON", "SELECT 1 FROM pair_notice WHERE friendship_id = $1 FOR UPDATE", "FROM pair_notice"],
    ["v1 OFF", "SELECT 1 FROM consent_owners WHERE friendship_id = $1 FOR UPDATE", "UPDATE consent_owners"],
    ["v2 confirm", "SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE", "FROM friendships"],
  ];
  it.each(underKey)("P3 under the key: %s behind %s", async (route, hold, fragment) => {
    const { viewer, id, accounts } = await pair();
    if (route === "v1 ON" || route === "v2 ON") await suite.pool.query("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, viewer.accountId]);
    if (hold.includes("consent_writers")) {
      await suite.pool.query("INSERT INTO consent_writers (friendship_id, account_id, writer) VALUES ($1, $2, $3)",
        [id, viewer.accountId, headersOf(viewer)["consent-writer"]]);
    }
    const receipt = await receiptFor(route, viewer, id);
    const job = await suite.pool.connect();
    try {
      const reply = await connection(async (holder) => {
        await holder.query(hold, [id]);
        const running = ask(route, viewer, id, receipt).then(wire);
        const request = await waitFor(await pidOf(holder), fragment);
        await job.query("BEGIN");
        let got = false;
        const keys = lockPairKeys(job, accounts, "exclusive").then(() => { got = true; });
        const jobPid = await waitFor(request.pid, "pg_advisory_xact_lock($1, $2)");
        expect(jobPid.query).toContain("pg_advisory_xact_lock($1, $2)");
        expect(got).toBe(false);
        await holder.query("COMMIT");
        await keys;
        await end(job, id, "consent erased");
        await job.query("COMMIT");
        return running;
      });
      expect(reply[0], `${route}: ${String(reply[1])}`).toBe(200);
      expect(wire(await ask(route, viewer, id, receipt))).toEqual(missing);
    } finally {
      await job.query("ROLLBACK");
      job.release();
    }
  });

  // P4: pair_notice and consent_owners gone on an OPEN pair.
  it.each(["v1", "v2"] as const)("P4 %s: OFF never fails on a missing notice row, ON is 500 and saves nothing", async (version) => {
    const { viewer, id } = await pair();
    const mine = async () => (await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, viewer.accountId])).rowCount;
    const stamps = async () => (await suite.pool.query(`SELECT f.consent_write_stamp_a, f.consent_write_stamp_b, o.write_stamp, o.account_id
      FROM friendships f JOIN consent_owners o ON o.friendship_id = f.id WHERE f.id = $1 ORDER BY o.account_id`, [id])).rows;
    await suite.pool.query("DELETE FROM pair_notice WHERE friendship_id = $1", [id]);
    expect((await ask(`${version} OFF`, viewer, id)).statusCode).toBe(200);
    expect(await mine()).toBe(0);
    const before = await stamps();
    expect(wire(await ask(`${version} ON`, viewer, id))).toEqual([500, '{"error":"internal"}']);
    expect(await mine()).toBe(0);
    expect(await stamps()).toEqual(before);
    expect((await ask(`${version} OFF`, viewer, id)).statusCode).toBe(200);
    await suite.pool.query("INSERT INTO consents VALUES ($1, $2)", [id, viewer.accountId]);
    expect((await ask("v3 OFF", viewer, id)).statusCode).toBe(200);
    expect(await mine()).toBe(0);
  });
  it.each(["v3 GET", "v3 ON", "v3 OFF", "v3 confirm"] as const)("P4 %s: a missing owner row on an open pair is 500, on an ended one 404", async (route) => {
    const { viewer, id } = await pair();
    const receipt = await receiptFor(route, viewer, id);
    await suite.pool.query("DELETE FROM consent_owners WHERE friendship_id = $1", [id]);
    expect(wire(await ask(route, viewer, id, receipt))).toEqual([500, '{"error":"internal"}']);
    await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [id]);
    expect(wire(await ask(route, viewer, id, receipt))).toEqual(missing);
  });

  // P5: a friendship from before 018 and 021 gets its rows from the migration, a later one from the trigger.
  it("P5 the consent rows exist for old and new friendships", async () => {
    const directory = new URL("../migrations/", import.meta.url);
    const files = (await readdir(directory)).filter((file) => file.endsWith(".sql")).sort();
    await connection(async (db) => {
      await db.query("CREATE SCHEMA old_shape");
      await db.query("SET LOCAL search_path = old_shape");
      const counts = [];
      for (const file of files) {
        if (file.startsWith("018") || file.startsWith("021") || file === files.at(-1)) {
          const n = file.slice(0, 3);
          for (const side of ["a", "b"]) {
            await db.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true)", [`${n}${side}`, `h_${n}${side}`]);
          }
          await db.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())", [`f${n}`, `${n}a`, `${n}b`]);
        }
        await db.query(await readFile(new URL(file, directory), "utf8"));
      }
      for (const { id } of (await db.query<{ id: string }>("SELECT id FROM friendships ORDER BY id")).rows) {
        counts.push([id, (await db.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1", [id])).rowCount,
          (await db.query("SELECT 1 FROM pair_notice WHERE friendship_id = $1", [id])).rowCount]);
      }
      seen("owners and notice", counts);
      expect(counts.length).toBe(3);
      expect(counts.every(([, owners, notice]) => owners === 2 && notice === 1)).toBe(true);
    });
  });

  // P6: the last terminal look of the actions. `end` decides what becomes of the call while the request waits.
  const ring = async () => {
    const call = await people.friendCall("ringing");
    await expect.poll(() => rings.has(call.id)).toBe(true);
    return call;
  };
  const actions = [["callee", "accept"], ["callee", "decline"], ["caller", "cancel"], ["caller", "end"], ["callee", "end"]] as const;
  it.each(actions.flatMap(([who, action]) => ["cancelled", "declined", "expired", "ended", "gone", "accepted"].map((to) => [who, action, to] as const)))(
    "P6 %s %s, the call becomes %s during the key wait", async (who, action, to) => {
      const call = await ring();
      const reply = await connection(async (job) => {
        await lockPairKeys(job, [call.caller.accountId, call.callee.accountId], "exclusive");
        const running = people.action(call[who], call.id, action).then(wire);
        await waitFor(await pidOf(job), "pg_advisory_xact_lock_shared");
        if (to === "gone") await job.query("DELETE FROM calls WHERE id = $1", [call.id]);
        else await job.query("UPDATE calls SET state = $2, accepted_at = CASE WHEN $2 = 'accepted' THEN clock_timestamp() END WHERE id = $1", [call.id, to]);
        await job.query("COMMIT");
        return running;
      });
      seen("P6", [who, action, to, ...reply]);
      if (to === "gone") expect(reply).toEqual(missing);
      else expect(reply[0]).not.toBe(404);
    });
  // The row is held under the same state twice: the request waits on the ROW, first live, then changed by the holder.
  it.each(["accepted", "cancelled", "expired", "gone"])("P6b accept waits on the call row, which becomes %s", async (to) => {
    const call = await ring();
    const reply = await connection(async (job) => {
      await job.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
      const running = people.action(call.callee, call.id, "accept").then(wire);
      await waitFor(await pidOf(job), "FROM calls WHERE id = $1 AND (NOT");
      if (to === "gone") await job.query("DELETE FROM calls WHERE id = $1", [call.id]);
      else await job.query("UPDATE calls SET state = $2, accepted_at = CASE WHEN $2 = 'accepted' THEN clock_timestamp() END WHERE id = $1", [call.id, to]);
      await job.query("COMMIT");
      return running;
    });
    seen("P6b", [to, ...reply]);
    if (to === "gone") expect(reply).toEqual(missing);
    else expect(reply[0]).toBe(409);
  });
  // A terminal call held by a clean-up that only writes other columns, in the last look: it is still there, so no 404.
  it("P6c the last look waits for a clean-up that keeps the call", async () => {
    const call = await ring();
    const reply = await connection(async (turn) => {
      await lockPairKeys(turn, [call.caller.accountId, call.callee.accountId], "exclusive");
      const running = people.action(call.callee, call.id, "accept").then(wire);
      const request = await waitFor(await pidOf(turn), "pg_advisory_xact_lock_shared");
      expect(request.query).toContain("shared");
      await turn.query("UPDATE calls SET state = 'cancelled' WHERE id = $1", [call.id]);
      return connection(async (clean) => {
        const write = clean.query("UPDATE calls SET room_sid = NULL, room_retry_at = clock_timestamp() WHERE id = $1", [call.id]);
        await waitFor(await pidOf(turn), "UPDATE calls SET room_sid");
        await turn.query("COMMIT");
        await write;
        await waitFor(await pidOf(clean), "state IN ('ended','expired','declined','cancelled') FOR UPDATE");
        await clean.query("COMMIT");
        return running;
      });
    });
    expect(reply).toEqual([409, '{"error":"conflict"}']);
  });

  // P7: POST /v1/calls in every state of the pair, with the exclusive key of the pair held: reply, headers and "did it wait".
  it("P7 call create, every state", async () => {
    const states: Array<[string, (p: Awaited<ReturnType<typeof pair>>) => Promise<{ who: Person; id: string }>]> = [
      ["stranger", async (p) => ({ who: await people.person(), id: p.id })],
      ["unknown", async (p) => ({ who: p.viewer, id: newOpaqueId("fshp") })],
      ["ended", async (p) => { await end(suite.pool as unknown as PoolClient, p.id, "ended"); return { who: p.viewer, id: p.id }; }],
      ["consent erased", async (p) => { await end(suite.pool as unknown as PoolClient, p.id, "consent erased"); return { who: p.viewer, id: p.id }; }],
      ["blocked by the peer", async (p) => { await people.block(p.peer, p.viewer); return { who: p.viewer, id: p.id }; }],
      ["blocked by me", async (p) => { await people.block(p.viewer, p.peer); return { who: p.viewer, id: p.id }; }],
      ["peer closed", async (p) => { await people.send("DELETE", "/v1/account", p.peer); return { who: p.viewer, id: p.id }; }],
      ["peer suspended", async (p) => { await suite.pool.query("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [p.peer.accountId]); return { who: p.viewer, id: p.id }; }],
      ["me suspended", async (p) => { await suite.pool.query("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [p.viewer.accountId]); return { who: p.viewer, id: p.id }; }],
      ["me suspended, ended", async (p) => { await end(suite.pool as unknown as PoolClient, p.id, "ended"); await suite.pool.query("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [p.viewer.accountId]); return { who: p.viewer, id: p.id }; }],
      ["me closed", async (p) => { await people.send("DELETE", "/v1/account", p.viewer); return { who: p.viewer, id: p.id }; }],
      ["session ended", async (p) => { await suite.pool.query("DELETE FROM sessions WHERE account_id = $1", [p.viewer.accountId]); return { who: p.viewer, id: p.id }; }],
      ["my consent off", async (p) => { await suite.pool.query("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [p.id, p.viewer.accountId]); return { who: p.viewer, id: p.id }; }],
    ];
    for (const [name, make] of states) {
      const p = await pair();
      const { who, id } = await make(p);
      const result = await connection(async (job) => {
        await lockPairKeys(job, p.accounts, "exclusive");
        const pid = await pidOf(job);
        let waited = false;
        const running = ask("call create", who, id);
        const watch = (async () => {
          for (let tries = 0; tries < 40; tries++) {
            if ((await waiters(pid)).length) { waited = true; await job.query("ROLLBACK"); return; }
            await delay(5);
          }
        })();
        const reply = await running;
        await watch;
        const { date: _date, ...headers } = reply.headers;
        return [...wire(reply), waited ? "waited" : "no wait", JSON.stringify(headers)];
      });
      seen("P7", [name, ...result]);
      expect.soft(result[2], name).toBe("no wait");
    }
  });

  // P8: who waits on the holder in the vanishing-call test? Every waiter's statement, for each of the runs.
  it.each(Array.from({ length: Number(process.env.RUNS ?? 40) }, (_, n) => n))("P8 the only waiter is the accept, %s", async () => {
    const call = await ring();
    const found = await connection(async (job) => {
      await lockPairKeys(job, [call.caller.accountId, call.callee.accountId], "exclusive");
      const pid = await pidOf(job);
      await delay(25);
      const early = await waiters(pid);
      const running = people.action(call.callee, call.id, "accept").then(wire);
      await waitFor(pid, "pg_advisory_xact_lock_shared");
      const late = await waiters(pid);
      await job.query("DELETE FROM calls WHERE id = $1", [call.id]);
      await job.query("COMMIT");
      return { early: early.length, late: late.length, reply: await running };
    });
    expect(found).toEqual({ early: 0, late: 1, reply: missing });
  });
});
