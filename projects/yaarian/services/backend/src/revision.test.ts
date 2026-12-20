import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import {
  CallConsentState, CallSettings, Friendship, FriendRequest, RegisterResponse, ServerEvent,
} from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { migrate } from "./db.js";
import { EVENT_PROTOCOL } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-028 slice 2: per-resource revision (docs/revision-design.md on PR #57, sections 1, 2, 3, 5; D-093 served watermark).
// Bits of the served value: mine = 1, mutual = 2, warmedUp = 4.

type User = RegisterResponse;
type Pair = { revision: number; mine: boolean; mutual: boolean; warmedUp: boolean };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const pairKey = ({ mine, mutual, warmedUp }: Pair) => `${mine}/${mutual}/${warmedUp}`;

describe.skipIf(skipDbTests)("revision backend (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let origin: string;
  let counter = 0;
  const sockets = new Set<WebSocket>();

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db });
    origin = `ws://127.0.0.1:${await startServer(app, 0)}`;
  }, 15_000);

  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await app?.close();
    await db?.close();
  }, 15_000);

  function send(method: HTTPMethods, url: string, user?: User, payload?: object) {
    return app.inject({
      method, url, ...(payload ? { payload } : {}),
      ...(user ? { headers: { authorization: `Bearer ${user.sessionToken}` } } : {}),
    });
  }

  async function user(): Promise<User> {
    const result = await app.inject({
      method: "POST", url: "/v1/accounts", payload: {
        installId: randomUUID(), handle: `rev_moth_${++counter}`, clientVersion: "1.0.0",
        acceptedTermsVersion: "2026-12-16", declaredAdult: true,
      },
    });
    expect(result.statusCode).toBe(201);
    return RegisterResponse.parse(result.json());
  }

  async function watch(who: User) {
    const socket = new WebSocket(`${origin}/v1/events`, [EVENT_PROTOCOL, who.sessionToken]);
    sockets.add(socket);
    const events: ServerEvent[] = [];
    socket.addEventListener("message", (event) => events.push(ServerEvent.parse(JSON.parse(String(event.data)))));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
    });
    const closed = new Promise<void>((resolve) => socket.addEventListener("close", () => resolve(), { once: true }));
    return {
      events,
      consent: () => events.flatMap((event) => event.type === "consent.updated" ? [event.state] : []),
      settings: () => events.flatMap((event) => event.type === "call_settings.updated" ? [event.settings] : []),
      async close() { socket.close(); await closed; sockets.delete(socket); await sleep(150); },
    };
  }

  async function friends(a: User, b: User): Promise<string> {
    const created = await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" });
    const request = FriendRequest.parse(created.json());
    await send("POST", `/v1/friend-requests/${request.id}/actions`, b, { requestId: request.id, action: "accept" });
    const list = (await send("GET", "/v1/friendships", a)).json<{ items: Friendship[] }>();
    return Friendship.parse(list.items.find((f) => f.friend === b.accountId)).id;
  }

  const consentPath = (id: string) => `/v1/friendships/${id}/call-consent`;
  const chat = (from: User, id: string) =>
    send("POST", `/v1/friendships/${id}/messages`, from, { friendshipId: id, text: "hello" });
  const toggle = (from: User, id: string, enabled: boolean) =>
    send("PUT", consentPath(id), from, { friendshipId: id, enabled });
  const read = async (from: User, id: string) => {
    const response = await send("GET", consentPath(id), from);
    expect(response.statusCode).toBe(200);
    return CallConsentState.parse(response.json()) as Pair & { friendshipId: string };
  };
  const put = async (from: User, id: string, enabled: boolean) => {
    const response = await toggle(from, id, enabled);
    expect(response.statusCode).toBe(200);
    return CallConsentState.parse(response.json()) as Pair & { friendshipId: string };
  };
  const settingsPut = (who: User, body: object) => send("PUT", "/v1/me/call-settings", who, body);
  const settingsGet = async (who: User) => CallSettings.parse((await send("GET", "/v1/me/call-settings", who)).json());

  // Friends whose friendship is warmed up by one message each (aged past WARMUP_MIN_AGE_HOURS). Both sides are at
  // served revision 2 (value: warmedUp) afterwards.
  async function warmFriends(a: User, b: User) {
    const id = await friends(a, b);
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    await chat(a, id);
    await chat(b, id);
    return id;
  }

  describe("call settings", () => {
    it("starts at revision 1, bumps once per changed value, and leaves identical PUTs and GETs alone", async () => {
      const a = await user();
      const stream = await watch(a);
      expect(await settingsGet(a)).toEqual({ receiveCalls: true, quietHours: null, revision: 1 });
      const quiet = { startUtcMinute: 1320, endUtcMinute: 360 };
      const first = await settingsPut(a, { receiveCalls: false, quietHours: quiet });
      expect(first.json()).toEqual({ receiveCalls: false, quietHours: quiet, revision: 2 });
      // Same values (also with the keys in another order): no bump, no event.
      for (const body of [{ receiveCalls: false, quietHours: quiet },
        { quietHours: { endUtcMinute: 360, startUtcMinute: 1320 }, receiveCalls: false }]) {
        expect((await settingsPut(a, body)).json()).toEqual({ receiveCalls: false, quietHours: quiet, revision: 2 });
      }
      for (let i = 0; i < 3; i += 1) expect((await settingsGet(a)).revision).toBe(2);
      expect((await settingsPut(a, { receiveCalls: true, quietHours: null })).json())
        .toEqual({ receiveCalls: true, quietHours: null, revision: 3 });
      await expect.poll(() => stream.settings().length).toBe(2);
      await sleep(100);
      expect(stream.settings()).toEqual([
        { receiveCalls: false, quietHours: quiet, revision: 2 },
        { receiveCalls: true, quietHours: null, revision: 3 },
      ]);
      await stream.close();
    });

    it("sends call_settings.updated to the account's own sessions only", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const [own, other] = await Promise.all([watch(a), watch(b)]);
      const again = await watch(a);
      await settingsPut(a, { receiveCalls: false, quietHours: null });
      await expect.poll(() => own.settings().length).toBe(1);
      await expect.poll(() => again.settings().length).toBe(1);
      await sleep(100);
      expect(other.events).toEqual([]);
      await Promise.all([own.close(), other.close(), again.close()]);
    });

    it("rejects a body that carries a revision and keeps the stored value", async () => {
      const a = await user();
      const rejected = await settingsPut(a, { receiveCalls: false, quietHours: null, revision: 9 });
      expect(rejected.statusCode).toBe(400);
      expect(await settingsGet(a)).toEqual({ receiveCalls: true, quietHours: null, revision: 1 });
    });

    it("keeps revisions unique and strictly increasing under concurrent writes from two sessions", async () => {
      const a = await user();
      const stream = await watch(a);
      const bodies = Array.from({ length: 12 }, (_, i) => ({
        receiveCalls: i % 2 === 0, quietHours: { startUtcMinute: i, endUtcMinute: i + 30 },
      }));
      const replies = (await Promise.all(bodies.map((body) => settingsPut(a, body)))).map((r) => CallSettings.parse(r.json()));
      const revisions = replies.map((reply) => reply.revision!);
      expect(new Set(revisions).size).toBe(bodies.length);
      expect(Math.max(...revisions)).toBe(bodies.length + 1);
      const final = await settingsGet(a);
      expect(final.revision).toBe(bodies.length + 1);
      await expect.poll(() => stream.settings().length).toBe(bodies.length);
      const top = stream.settings().reduce((best, event) => event.revision! > best.revision! ? event : best);
      expect(top).toEqual(final);
      expect(replies.find((reply) => reply.revision === final.revision)).toEqual(final);
      await stream.close();
    });

    it("answers 401 to a suspended account and bumps nothing", async () => {
      const a = await user();
      await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [a.accountId]);
      expect((await settingsPut(a, { receiveCalls: false, quietHours: null })).statusCode).toBe(401);
      const row = await db.pool.query("SELECT call_settings_revision AS revision FROM accounts WHERE id = $1", [a.accountId]);
      expect(row.rows[0]).toEqual({ revision: 1 });
    });
  });

  describe("consent revision (served watermark)", () => {
    it("starts at 1 and warm-up sends each side its own projection one revision higher", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const [wa, wb] = await Promise.all([watch(a), watch(b)]);
      const id = await friends(a, b);
      expect(await read(a, id)).toEqual({ friendshipId: id, mine: false, mutual: false, warmedUp: false, revision: 1 });
      await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
      await chat(a, id);
      await chat(b, id);
      const expected = { friendshipId: id, mine: false, mutual: false, warmedUp: true, revision: 2 };
      await expect.poll(() => wa.consent()).toEqual([expected]);
      await expect.poll(() => wb.consent()).toEqual([expected]);
      expect(await read(a, id)).toEqual(expected);
      expect(await read(b, id)).toEqual(expected);
      await Promise.all([wa.close(), wb.close()]);
    });

    it("bumps once per changed projection; a repeated PUT and every GET leave it unchanged", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const id = await warmFriends(a, b);
      const stream = await watch(a);
      expect((await put(a, id, true)).revision).toBe(3);
      expect((await put(a, id, true)).revision).toBe(3);
      for (let i = 0; i < 3; i += 1) expect((await read(a, id)).revision).toBe(3);
      expect(await put(a, id, false)).toMatchObject({ mine: false, revision: 4 });
      expect(await put(a, id, false)).toMatchObject({ mine: false, revision: 4 });
      expect(await read(a, id)).toMatchObject({ revision: 4 });
      // Own events carry the same pair as the reply, on every PUT (also a repeated one).
      await expect.poll(() => stream.consent().length).toBe(4);
      expect(stream.consent().map((state) => state.revision)).toEqual([3, 3, 4, 4]);
      await stream.close();
    });

    it("the friend's mutual enable reaches a connected viewer with the next revision, then the viewer's reply agrees", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const id = await warmFriends(a, b);
      await put(a, id, true);
      const wa = await watch(a);
      await put(b, id, true);
      await expect.poll(() => wa.consent().length).toBe(1);
      expect(wa.consent()[0]).toEqual({ friendshipId: id, mine: true, mutual: true, warmedUp: true, revision: 4 });
      expect(await read(a, id)).toEqual(wa.consent()[0]);
      await wa.close();
    });

    it("privacy: the friend's non-mutual enable and disable change nothing the viewer is shown", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const id = await warmFriends(a, b);
      const wa = await watch(a);
      const shown = await read(a, id);
      await put(b, id, true);
      await put(b, id, false);
      await put(b, id, true);
      await put(b, id, false);
      await sleep(150);
      expect(wa.events).toEqual([]);
      expect(await read(a, id)).toEqual(shown);
      await wa.close();
    });

    it("model check 1: a viewer on and offline sees no gap after the friend's enable then disable", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const id = await warmFriends(a, b);
      const shown = await put(a, id, true);
      await put(b, id, true);
      await put(b, id, false);
      await sleep(150);
      expect(await read(a, id)).toEqual(shown);
    });

    it("model check 1b: a friend job with the viewer not connected is dropped unmarked (gap 0, not 2)", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const id = await warmFriends(a, b);
      const shown = await put(a, id, true);
      for (let cycle = 0; cycle < 3; cycle += 1) {
        await put(b, id, true);
        await put(b, id, false);
      }
      await sleep(250);
      // The viewer's served revision was never moved by the dropped friend jobs (no marks at all: gap 0, not 2).
      const stored = await db.pool.query(`
        SELECT CASE WHEN account_a = $2 THEN consent_served_revision_a ELSE consent_served_revision_b END AS revision
        FROM friendships WHERE id = $1`, [id, a.accountId]);
      expect(stored.rows[0]).toEqual({ revision: shown.revision });
      expect(await read(a, id)).toEqual(shown);
    });

    it("model checks 2-3: a silent revoke and re-enable does not move a connected viewer's revision", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const id = await warmFriends(a, b);
      await put(b, id, true);
      const mutual = await put(a, id, true);
      expect(mutual).toMatchObject({ mutual: true });
      const wa = await watch(a);
      for (let cycle = 0; cycle < 3; cycle += 1) {
        await put(b, id, false);
        await put(b, id, true);
      }
      await expect.poll(() => wa.consent().length).toBeGreaterThan(0);
      await sleep(200);
      for (const event of wa.consent()) expect(event).toEqual(mutual);
      expect(await read(a, id)).toEqual(mutual);
      await wa.close();
    });

    it("a revoke by the friend is seen by the viewer as one revision up, and the return falls back", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const id = await warmFriends(a, b);
      await put(b, id, true);
      const mutual = await put(a, id, true);
      await put(b, id, false);
      const off = await read(a, id);
      expect(off).toMatchObject({ mine: true, mutual: false, revision: mutual.revision! + 1 });
      await put(b, id, true);
      expect(await read(a, id)).toEqual({ ...mutual, revision: mutual.revision! + 2 });
    });

    it("concurrent PUTs from both friends and two sessions agree on the final value and revision", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const id = await warmFriends(a, b);
      const [wa, wb] = await Promise.all([watch(a), watch(b)]);
      const steps = Array.from({ length: 16 }, (_, i) => ({ who: i % 3 === 0 ? b : a, enabled: i % 4 < 2 }));
      const replies = await Promise.all(steps.map(({ who, enabled }) => toggle(who, id, enabled)));
      const seen = new Map<string, Pair[]>([[a.accountId, []], [b.accountId, []]]);
      replies.forEach((reply, i) => {
        expect(reply.statusCode).toBe(200);
        seen.get(steps[i]!.who.accountId)!.push(CallConsentState.parse(reply.json()) as Pair);
      });
      await sleep(400);
      for (const [who, stream] of [[a, wa], [b, wb]] as const) {
        const pairs = [...seen.get(who.accountId)!, ...stream.consent() as Pair[]];
        const final = await read(who, id);
        // One revision names one value; the highest revision seen is the final state.
        const byRevision = new Map<number, string>();
        for (const pair of pairs) {
          const value = pairKey(pair);
          expect(byRevision.get(pair.revision) ?? value).toBe(value);
          byRevision.set(pair.revision, value);
        }
        expect(Math.max(...pairs.map((pair) => pair.revision), 0)).toBeLessThanOrEqual(final.revision);
        const top = pairs.filter((pair) => pair.revision === Math.max(...pairs.map((p) => p.revision)))[0]!;
        if (top.revision === final.revision) expect(pairKey(top)).toBe(pairKey(final));
      }
      await Promise.all([wa.close(), wb.close()]);
    });

    it("block removes the resource for both sides and sends the blocked side nothing", async () => {
      const [a, b] = await Promise.all([user(), user()]);
      const id = await warmFriends(a, b);
      await put(a, id, true);
      const wb = await watch(b);
      expect((await send("POST", "/v1/blocks", a, { accountId: b.accountId })).statusCode).toBe(204);
      for (const who of [a, b]) expect((await send("GET", consentPath(id), who)).statusCode).toBe(404);
      expect((await toggle(a, id, true)).statusCode).toBe(404);
      await sleep(100);
      expect(wb.events).toEqual([]);
      await wb.close();
    });

    it("a new friendship starts again at revision 1", async () => {
      const [a, b, c] = await Promise.all([user(), user(), user()]);
      await warmFriends(a, b);
      const id = await friends(a, c);
      expect(await read(a, id)).toMatchObject({ revision: 1 });
      expect(await read(c, id)).toMatchObject({ revision: 1 });
    });

    // Checks 5-7: random schedules. Monotonic and unique per viewer; zero information (the revisions a viewer was
    // sent are dense: 1..top, each step caused by a value that differs from the previous level); the viewer converges.
    it.each([
      { seed: 11, connected: true }, { seed: 29, connected: true }, { seed: 7, connected: false }, { seed: 41, connected: false },
    ])("random schedule seed $seed (viewer connected: $connected)", async ({ seed, connected }) => {
      let state = seed;
      const random = () => {
        state = (state * 1103515245 + 12345) % 2_147_483_648;
        return state / 2_147_483_648;
      };
      const [v, f] = await Promise.all([user(), user()]);
      const id = await warmFriends(v, f);
      const stream = connected ? await watch(v) : undefined;
      const replies: Pair[] = [];
      const friendReplies: Pair[] = [];
      for (let step = 0; step < 30; step += 1) {
        const roll = random();
        if (roll < 0.3) replies.push(await put(v, id, random() < 0.6));
        else if (roll < 0.7) friendReplies.push(await put(f, id, random() < 0.6));
        else if (roll < 0.9) replies.push(await read(v, id));
        else friendReplies.push(await read(f, id));
      }
      replies.push(await read(v, id));
      await sleep(400);
      for (const sequence of [replies, friendReplies]) {
        sequence.forEach((pair, i) => { if (i) expect(pair.revision).toBeGreaterThanOrEqual(sequence[i - 1]!.revision); });
      }
      const sent = [...replies, ...(stream?.consent() ?? []) as Pair[]];
      const byRevision = new Map<number, string>();
      for (const pair of sent) {
        expect(byRevision.get(pair.revision) ?? pairKey(pair)).toBe(pairKey(pair));
        byRevision.set(pair.revision, pairKey(pair));
      }
      const levels = [...byRevision.keys()].sort((x, y) => x - y);
      expect(levels).toEqual(Array.from({ length: levels.length }, (_, i) => levels[0]! + i));
      levels.forEach((level, i) => { if (i) expect(byRevision.get(level)).not.toBe(byRevision.get(level - 1)); });
      // The client keeps the highest revision it saw: that equals the server's final pair.
      const final = replies.at(-1)!;
      const client = sent.reduce((best, pair) => pair.revision > best.revision ? pair : best);
      expect(pairKey(client)).toBe(pairKey(final));
      expect(client.revision).toBe(final.revision);
      await stream?.close();
    }, 30_000);
  });

  it("T-028 fixture: services/backend/test-fixtures/revision-replies.json matches live replies and events", async () => {
    const fixture = JSON.parse(await readFile(new URL("../test-fixtures/revision-replies.json", import.meta.url), "utf8"));
    expect(Object.keys(fixture).sort()).toEqual(["callSettingsUpdatedEvent", "consentGet", "consentUpdatedEvent", "settingsGet"]);
    const [a, b] = await Promise.all([user(), user()]);
    const id = await warmFriends(a, b);
    const stream = await watch(a);
    await put(a, id, true);
    const quiet = { startUtcMinute: 1320, endUtcMinute: 360 };
    await settingsPut(a, { receiveCalls: false, quietHours: quiet });
    const live = {
      consentGet: await read(a, id), settingsGet: await settingsGet(a),
    };
    await expect.poll(() => stream.events.length).toBe(2);
    const rewrite = (value: unknown) => JSON.parse(JSON.stringify(value)
      .replaceAll(id, fixture.consentGet.friendshipId)
      .replace(/"eventId":"[^"]+"/g, () => `"eventId":"EVT"`));
    const consentEvent = stream.events.find((event) => event.type === "consent.updated")!;
    const settingsEvent = stream.events.filter((event) => event.type === "call_settings.updated").at(-1)!;
    const expected = rewrite({
      consentGet: fixture.consentGet, settingsGet: fixture.settingsGet,
      consentUpdatedEvent: fixture.consentUpdatedEvent, callSettingsUpdatedEvent: fixture.callSettingsUpdatedEvent,
    });
    expect(rewrite({
      ...live, consentUpdatedEvent: consentEvent, callSettingsUpdatedEvent: settingsEvent,
    })).toEqual(expected);
    // Every fixture member has a revision and parses through the shared contract.
    expect(CallConsentState.parse(fixture.consentGet).revision).toBeGreaterThanOrEqual(1);
    expect(CallSettings.parse(fixture.settingsGet).revision).toBeGreaterThanOrEqual(1);
    expect(ServerEvent.parse(fixture.consentUpdatedEvent)).toMatchObject({ state: { revision: expect.any(Number) } });
    expect(ServerEvent.parse(fixture.callSettingsUpdatedEvent)).toMatchObject({ settings: { revision: expect.any(Number) } });
    await stream.close();
  });
});

// The migration test names every pre-existing column of the changed tables and their seeded values (F-T-019-601: no
// whole-row or partial projection) and ignores migrations added after it.
describe.skipIf(skipDbTests)("migration 011_resource_revision", () => {
  const MIGRATION = "011_resource_revision.sql";
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;

  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);

  it("seeds each existing served value from that side's projection and starts every resource at revision 1", async () => {
    // A fresh schema holding every migration before this one, with rows that predate it.
    const url = new URL(db.config.DATABASE_URL);
    const { Pool } = await import("pg");
    const probeSchema = `mig_${randomUUID().replaceAll("-", "_")}`;
    const owner = new Pool({ connectionString: url.href.replace(/\?.*$/, "") });
    await owner.query(`CREATE SCHEMA ${probeSchema}`);
    const pool = new Pool({ connectionString: url.href.replace(/\?.*$/, ""), options: `-c search_path=${probeSchema}` });
    try {
      const directory = new URL("../migrations/", import.meta.url);
      const files = (await readdir(directory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
      const before = files.filter((name) => name < MIGRATION);
      expect(files).toContain(MIGRATION);
      await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
      for (const file of before) {
        await pool.query(await readFile(new URL(file, directory), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      const account = (id: string, receive: boolean, quiet: string | null) => pool.query(`
        INSERT INTO accounts (id, handle, terms_version, declared_adult, receive_calls, quiet_hours)
        VALUES ($1, $1, '2026-12-16', true, $2, $3)`, [id, receive, quiet]);
      await account("acct_a", true, null);
      await account("acct_b", false, '{"startUtcMinute":1,"endUtcMinute":2}');
      await account("acct_c", true, null);
      const friendship = (id: string, a: string, b: string, warmed: boolean, removed: boolean) => pool.query(`
        INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at)
        VALUES ($1, $2, $3, '2026-12-01T00:00:00Z', $4, $5)`,
      [id, a, b, warmed ? "2026-12-02T00:00:00Z" : null, removed ? "2026-12-03T00:00:00Z" : null]);
      await friendship("fshp_both", "acct_a", "acct_b", true, false);
      await friendship("fshp_one", "acct_a", "acct_c", true, false);
      await friendship("fshp_cold", "acct_b", "acct_c", false, false);
      await friendship("fshp_gone", "acct_a", "acct_c", true, true);
      await pool.query(`INSERT INTO consents VALUES ('fshp_both','acct_a'),('fshp_both','acct_b'),('fshp_one','acct_a'),
        ('fshp_gone','acct_c')`);

      await migrate(pool);
      await migrate(pool); // a repeated run changes nothing; later migrations are not part of this test

      const friendships = await pool.query(`
        SELECT id, account_a, account_b, since, warmed_up_at, removed_at,
          consent_served_revision_a, consent_served_revision_b, consent_served_value_a, consent_served_value_b
        FROM friendships ORDER BY id`);
      expect(friendships.rows).toEqual([
        { id: "fshp_both", account_a: "acct_a", account_b: "acct_b", since: new Date("2026-12-01T00:00:00Z"),
          warmed_up_at: new Date("2026-12-02T00:00:00Z"), removed_at: null,
          consent_served_revision_a: 1, consent_served_revision_b: 1, consent_served_value_a: 7, consent_served_value_b: 7 },
        { id: "fshp_cold", account_a: "acct_b", account_b: "acct_c", since: new Date("2026-12-01T00:00:00Z"),
          warmed_up_at: null, removed_at: null,
          consent_served_revision_a: 1, consent_served_revision_b: 1, consent_served_value_a: 0, consent_served_value_b: 0 },
        { id: "fshp_gone", account_a: "acct_a", account_b: "acct_c", since: new Date("2026-12-01T00:00:00Z"),
          warmed_up_at: new Date("2026-12-02T00:00:00Z"), removed_at: new Date("2026-12-03T00:00:00Z"),
          consent_served_revision_a: 1, consent_served_revision_b: 1, consent_served_value_a: 4, consent_served_value_b: 5 },
        { id: "fshp_one", account_a: "acct_a", account_b: "acct_c", since: new Date("2026-12-01T00:00:00Z"),
          warmed_up_at: new Date("2026-12-02T00:00:00Z"), removed_at: null,
          consent_served_revision_a: 1, consent_served_revision_b: 1, consent_served_value_a: 5, consent_served_value_b: 4 },
      ]);
      const accounts = await pool.query(`
        SELECT id, install_id, handle, client_version, terms_version::text AS terms_version, declared_adult, age_assurance,
          status, interests, languages, receive_calls, quiet_hours, profile_set, call_settings_revision
        FROM accounts ORDER BY id`);
      expect(accounts.rows).toEqual([
        { id: "acct_a", install_id: null, handle: "acct_a", client_version: null, terms_version: "2026-12-16",
          declared_adult: true, age_assurance: "declared", status: "active", interests: [], languages: ["en"],
          receive_calls: true, quiet_hours: null, profile_set: false, call_settings_revision: 1 },
        { id: "acct_b", install_id: null, handle: "acct_b", client_version: null, terms_version: "2026-12-16",
          declared_adult: true, age_assurance: "declared", status: "active", interests: [], languages: ["en"],
          receive_calls: false, quiet_hours: { startUtcMinute: 1, endUtcMinute: 2 }, profile_set: false,
          call_settings_revision: 1 },
        { id: "acct_c", install_id: null, handle: "acct_c", client_version: null, terms_version: "2026-12-16",
          declared_adult: true, age_assurance: "declared", status: "active", interests: [], languages: ["en"],
          receive_calls: true, quiet_hours: null, profile_set: false, call_settings_revision: 1 },
      ]);
      const consents = await pool.query("SELECT friendship_id, account_id FROM consents ORDER BY friendship_id, account_id");
      expect(consents.rows).toEqual([
        { friendship_id: "fshp_both", account_id: "acct_a" }, { friendship_id: "fshp_both", account_id: "acct_b" },
        { friendship_id: "fshp_gone", account_id: "acct_c" }, { friendship_id: "fshp_one", account_id: "acct_a" },
      ]);
      const applied = await pool.query("SELECT filename FROM schema_migrations WHERE filename = $1", [MIGRATION]);
      expect(applied.rowCount).toBe(1);
    } finally {
      await pool.end();
      try { await owner.query(`DROP SCHEMA ${probeSchema} CASCADE`); } finally { await owner.end(); }
    }
  });
});
