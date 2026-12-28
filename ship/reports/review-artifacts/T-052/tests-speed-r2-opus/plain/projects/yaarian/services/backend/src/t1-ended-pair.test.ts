import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { lockCall, reconcileAcceptedCalls } from "./calls/routes.js";
import { lockPairKeys, transact } from "./db.js";
import { Delivery } from "./delivery.js";
import { idleMedia } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { callPeople, type Person } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const missing = [404, '{"error":"not_found"}'];
const wire = (reply: { statusCode: number; body: string }) => [reply.statusCode, reply.body];
const save = async (name: string, data: unknown) => {
  const directory = process.env.T1_REPLY_LOG_DIR;
  if (directory) await writeFile(`${directory}/${name}.json`, JSON.stringify(data, null, 2));
};
const routes = ["chat GET", "chat POST", "v1 GET", "v1 PUT", "v2 GET", "v2 PUT", "v2 confirm",
  "v3 GET", "v3 PUT", "v3 confirm", "call create"] as const;
type Route = typeof routes[number];

describe.skipIf(skipDbTests)("T1 open friendship routes", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let probeOccupancy = idleMedia.occupied;
  const sentRings = new Set<string>();
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, media: { ...idleMedia, occupied: (id) => probeOccupancy(id) },
      push: { standard: () => undefined, voip: (_account, payload) => { sentRings.add(payload.callId); } }, config: {
      ...suite.config, CONSENT_V3_ENABLED: true, FRIEND_CALLS_ENABLED: true, CALL_RING_TIMEOUT_SECONDS: 60,
    } });
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => {
    try { await app?.close(); } finally { await suite?.close(); }
  });

  const ask = (route: Route, who: Person, friendshipId: string) => {
    const headers = { authorization: `Bearer ${who.sessionToken}`, "consent-writer": randomUUID() };
    if (route === "call create") return app.inject({ method: "POST", url: "/v1/calls", headers, payload: { friendshipId } });
    const [version, verb] = route.split(" ");
    const chat = version === "chat";
    const confirm = verb === "confirm";
    const method = verb === "GET" ? "GET" : confirm || chat ? "POST" : "PUT";
    const url = `/${chat ? "v1" : version}/friendships/${friendshipId}/${chat ? "messages" : "call-consent"}${confirm ? "/confirm" : ""}`;
    const update = { friendshipId, enabled: true };
    const payload = confirm ? { receipt: `cr1_${"a".repeat(341)}A` }
      : chat ? { friendshipId, text: "hello" }
      : version === "v3" ? { ...update, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 }
      : update;
    return app.inject({ method, url, headers, ...(method === "GET" ? {} : { payload }) });
  };
  const pair = async () => {
    const viewer = await people.person();
    const peer = await people.person();
    return { viewer, peer, id: await people.enabled(viewer, peer), accounts: [viewer.accountId, peer.accountId] };
  };
  const unfriend = (id: string) =>
    suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [id]);
  const ringDelivered = (id: string) => expect.poll(() => sentRings.has(id)).toBe(true);
  async function ring() {
    const call = await people.friendCall("ringing");
    await ringDelivered(call.id);
    return call;
  }
  async function waitOn(holder: PoolClient, fragment: string) {
    const { rows: [backend] } = await holder.query("SELECT pg_backend_pid() AS pid");
    await expect.poll(async () => (await suite.pool.query(`SELECT 1 FROM pg_stat_activity
      WHERE application_name = current_setting('application_name') AND $1 = ANY(pg_blocking_pids(pid))
      AND position($2 in query) > 0`, [backend.pid, fragment])).rowCount).toBeGreaterThan(0);
  }

  it("answers with the same status and body for all unavailable friendships", async () => {
    const open = await pair();
    const blocked = await pair();
    expect((await people.block(blocked.peer, blocked.viewer)).statusCode).toBe(204);
    const unfriended = await pair();
    await unfriend(unfriended.id);
    const closed = await pair();
    expect((await people.send("DELETE", "/v1/account", closed.peer)).statusCode).toBe(200);
    const cases = [
      ["stranger", await people.person(), open.id], ["unknown", open.viewer, newOpaqueId("fshp")],
      ["blocked", blocked.viewer, blocked.id], ["unfriended", unfriended.viewer, unfriended.id], ["closed", closed.viewer, closed.id],
    ] as const;
    const record = async (route: Route, [reason, viewer, id]: typeof cases[number]) => {
      const started = performance.now();
      const reply = wire(await ask(route, viewer, id));
      return { reason, route, reply, elapsed: Math.round(performance.now() - started) };
    };
    const table = [];
    for (const route of routes.filter((route) => !route.startsWith("v3 "))) {
      for (const scenario of cases) table.push(await record(route, scenario));
    }
    // Interleave viewers to stay within admission's per-account limits during the two-second reply hold.
    const v3 = routes.filter((route) => route.startsWith("v3 ")).flatMap((route) => cases.map((scenario) => ({ route, scenario })));
    const batchSize = process.env.T1_SERIAL_REPLIES === "1" ? 1 : 4;
    for (let start = 0; start < v3.length; start += batchSize) {
      table.push(...await Promise.all(v3.slice(start, start + batchSize).map(({ route, scenario }) => record(route, scenario))));
    }
    await save("friendship-replies", table);
    for (const { reason, route, reply, elapsed } of table) {
      expect(reply, `${route}, ${reason}`).toEqual(missing);
      if (route.startsWith("v3 ")) expect(elapsed, `${route}, ${reason}`).toBeGreaterThanOrEqual(1950);
    }
  }, 45_000);

  it("preserves accept replies after cancel, a live ring on a removed friendship, and block", async () => {
    const replies = [];
    // T-027 has an unfriend contract but no route on this base. This fixture leaves the ring live.
    for (const end of ["cancel", "live call, closed pair", "block"]) {
      const { caller, callee, id, friendshipId } = await people.friendCall("ringing");
      if (end === "cancel") expect((await people.action(caller, id, "cancel")).statusCode).toBe(200);
      else if (end === "block") expect((await people.block(caller, callee)).statusCode).toBe(204);
      else {
        if (!friendshipId) throw new Error("test ring has no friendship");
        await unfriend(friendshipId);
      }
      replies.push({ end, reply: wire(await people.action(callee, id, "accept")) });
    }
    await save("accept-replies", replies);
    expect(replies).toMatchObject([
      { end: "cancel", reply: [409, '{"error":"conflict"}'] },
      { end: "live call, closed pair", reply: [409, '{"error":"not_accepted"}'] },
      { end: "block", reply: [409, '{"error":"conflict"}'] },
    ]);
  }, 15_000);

  const withoutWait = async (accounts: string[], request: () => ReturnType<typeof ask>) => {
    const holder = await suite.pool.connect();
    const release = new AbortController();
    let running: ReturnType<typeof ask> | undefined;
    try {
      await holder.query("BEGIN");
      await lockPairKeys(holder, accounts, "exclusive");
      const pid = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]?.pid;
      running = request();
      const blocked = async () => {
        while (!release.signal.aborted) {
          const wait = await suite.pool.query(`SELECT 1 FROM pg_stat_activity
            WHERE application_name = current_setting('application_name') AND $1 = ANY(pg_blocking_pids(pid))
            AND query LIKE 'SELECT pg_advisory_xact_lock%'`, [pid]);
          if (wait.rowCount) return "waited";
          await delay(10);
        }
      };
      return await Promise.race([running.then(wire), blocked()]);
    } finally {
      release.abort();
      await holder.query("ROLLBACK");
      holder.release();
      await running;
    }
  };

  it.each(routes)("%s waits for an open pair and skips the key for an ended pair", async (route) => {
    const { id, viewer, accounts } = await pair();
    const request = () => ask(route, viewer, id);
    const opened = await people.whileHeld((db) => lockPairKeys(db as Parameters<typeof lockPairKeys>[0], accounts, "exclusive"), request);
    expect(opened.statusCode).toBe(route.endsWith("confirm") ? 409 : route === "chat POST" || route === "call create" ? 201 : 200);
    if (route === "call create") await ringDelivered(opened.json<{ id: string }>().id);
    await unfriend(id);
    expect(await withoutWait(accounts, request), route).toEqual(missing);
  }, 12_000);

  it("call create skips the key when the pair ends during the media probe", async () => {
    const { id, caller, callee, friendshipId } = await ring();
    if (!friendshipId) throw new Error("test call has no friendship");
    expect((await people.action(callee, id, "accept")).statusCode).toBe(200);
    let probed = false;
    probeOccupancy = async (callId) => {
      expect(callId).toBe(id);
      await unfriend(friendshipId);
      probed = true;
      return false;
    };
    try {
      expect(await withoutWait([caller.accountId, callee.accountId], () => ask("call create", caller, friendshipId))).toEqual(missing);
      expect(probed).toBe(true);
    } finally {
      probeOccupancy = idleMedia.occupied;
    }
  });

  const eraseWhileWaiting = async (route: Route, eraseFriendship: boolean) => {
    const { viewer, id, accounts } = await pair();
    let remove: () => Promise<void> = async () => { throw new Error("test did not establish the pair lock"); };
    const reply = await people.whileHeld(async (db) => {
      await lockPairKeys(db as Parameters<typeof lockPairKeys>[0], accounts, "exclusive");
      remove = async () => {
        await db.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '49 hours' WHERE id = $1", [id]);
        for (const table of ["consent_ops", "consent_writers", "consents", "consent_owners", "pair_notice"]) {
          await db.query(`DELETE FROM ${table} WHERE friendship_id = $1`, [id]);
        }
        if (eraseFriendship) {
          await db.query("DELETE FROM messages WHERE friendship_id = $1", [id]);
          await db.query("DELETE FROM friendships WHERE id = $1", [id]);
        }
      };
    }, () => ask(route, viewer, id), () => remove());
    expect(wire(reply)).toEqual(missing);
  };
  it.each(routes)("%s answers 404 when its friendship vanishes during the wait", async (route) => {
    await eraseWhileWaiting(route, true);
  });
  it.each(routes.filter((route) => /^v[123] /.test(route)))("%s rechecks under the key and rejects the ended friendship before reading erased consent", async (route) => {
    await eraseWhileWaiting(route, false);
  });

  const repeats = Array.from({ length: Number(process.env.T1_ACCEPT_REPEATS ?? 1) }, (_, index) => index + 1);
  it.each(repeats)("accept answers 404 when the call vanishes during the wait (%i)", async () => {
    const { caller, callee, id } = await ring();
    const reply = await people.whileHeld(async (db) => {
      await lockPairKeys(db as Parameters<typeof lockPairKeys>[0], [caller.accountId, callee.accountId], "exclusive");
      await db.query("DELETE FROM calls WHERE id = $1", [id]);
    }, () => people.action(callee, id, "accept"));
    expect(wire(reply)).toEqual(missing);
  });

  it("accept answers 404 when the final terminal row wait loses the call", async () => {
    const { caller, callee, id } = await ring();
    const [turn, erase] = await Promise.all([suite.pool.connect(), suite.pool.connect()]);
    let pending: ReturnType<typeof people.action> | undefined;
    try {
      await turn.query("BEGIN");
      await lockPairKeys(turn, [caller.accountId, callee.accountId], "exclusive");
      await turn.query("UPDATE calls SET state = 'cancelled' WHERE id = $1", [id]);
      pending = people.action(callee, id, "accept");
      await waitOn(turn, "pg_advisory_xact_lock_shared($1, $2)");
      await erase.query("BEGIN");
      const deletion = erase.query("DELETE FROM calls WHERE id = $1", [id]);
      await waitOn(turn, "DELETE FROM calls");
      await turn.query("COMMIT");
      expect((await deletion).rowCount).toBe(1);
      await waitOn(erase, "state IN ('ended','expired','declined','cancelled') FOR UPDATE");
      await erase.query("COMMIT");
      expect(wire(await pending)).toEqual(missing);
    } finally {
      await turn.query("ROLLBACK");
      await erase.query("ROLLBACK");
      turn.release();
      erase.release();
      await pending;
    }
  });

  it.each(["v3 GET", "v3 PUT", "v1 PUT"] as const)("%s flags missing consent on an open friendship", async (route) => {
    const { viewer, id } = await pair();
    if (route === "v1 PUT") {
      await suite.pool.query("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, viewer.accountId]);
      await suite.pool.query("DELETE FROM pair_notice WHERE friendship_id = $1", [id]);
    } else await suite.pool.query("DELETE FROM consent_owners WHERE friendship_id = $1", [id]);
    expect.soft(wire(await ask(route, viewer, id))).toEqual([500, '{"error":"internal"}']);
    await unfriend(id);
    expect(wire(await ask(route, viewer, id))).toEqual(missing);
  });

  it("rechecks the viewer's suspension after the pair wait", async () => {
    const { viewer, id, accounts } = await pair();
    let suspend: () => Promise<unknown> = async () => { throw new Error("pair lock missing"); };
    const reply = await people.whileHeld(async (db) => {
      await lockPairKeys(db as PoolClient, accounts, "exclusive");
      suspend = () => db.query("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [viewer.accountId]);
    }, () => ask("chat GET", viewer, id), () => suspend());
    expect(wire(reply)).toEqual([403, '{"error":"suspended"}']);
  });

  it("an internal live-only lock skips a call already gone", async () => {
    await expect(transact(suite.pool, (db) => lockCall(db, newOpaqueId("call"), undefined, true))).resolves.toBeUndefined();
  });

  it("accepted-call reconciliation skips a vanished first call and handles the next", async () => {
    const overdue = (seconds: number) => people.practiceCall({
      plannedEndAt: new Date(Date.now() - seconds * 1_000), createdAt: new Date(Date.now() - 120_000),
      acceptedAt: new Date(Date.now() - 90_000),
    });
    const gone = await overdue(9), next = await overdue(1);
    await suite.pool.query("UPDATE calls SET room_retry_at = clock_timestamp() - interval '9 minutes' WHERE id = $1", [gone.id]);
    const on: Services = { pool: suite.pool, config: suite.config, media: idleMedia, warnRoomCleanup: () => undefined,
      delivery: new Delivery(undefined), rate: {} as Services["rate"] };
    await people.whileHeld(async (db) => {
      await lockPairKeys(db as PoolClient, [gone.caller.accountId, gone.callee.accountId], "exclusive");
      await db.query("DELETE FROM calls WHERE id = $1", [gone.id]);
    }, () => reconcileAcceptedCalls(on));
    expect((await suite.pool.query("SELECT state FROM calls WHERE id = $1", [next.id])).rows).toEqual([{ state: "ended" }]);
    await overdue(2);
    const broken = Object.assign(Object.create(suite.pool) as Pool, { query: suite.pool.query.bind(suite.pool),
      connect: async () => { throw new Error("unrelated database failure"); } });
    await expect(reconcileAcceptedCalls({ ...on, pool: broken })).rejects.toThrow("unrelated database failure");
  });
});
