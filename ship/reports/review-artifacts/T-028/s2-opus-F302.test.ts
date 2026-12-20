// F-T-028-302 reproduction (T-028 slice 2 round-1 Opus review, head c71c45b): the two mutants the design note names
// for the friend event ("send before mark", "mark a stale pair"; revision-design.md sections 1 and 5) survive the
// slice's DB tests (s2-opus-mutate.mjs m02, m03). These two tests PASS at c71c45b and FAIL under those mutants.
// Copy to projects/yaarian/services/backend/src/ and run from services/backend:
//   YAARIAN_DB_TESTS=1 npx vitest run src/s2-opus-F302.test.ts
//   YAARIAN_DB_TESTS=1 node <artifacts>/s2-opus-mutate.mjs m02 m03   (after adding this file to the mutate run list)
import { randomUUID } from "node:crypto";

import {
  CallConsentState, Friendship, FriendRequest, RegisterResponse, ServerEvent,
} from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { EVENT_PROTOCOL } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type User = RegisterResponse;
type Pair = { revision: number; mine: boolean; mutual: boolean; warmedUp: boolean };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const key = ({ mine, mutual, warmedUp }: Pair) => `${mine}/${mutual}/${warmedUp}`;

describe.skipIf(skipDbTests)("F-T-028-302: friend-event mutants named by the design", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let origin = "";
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

  const send = (method: HTTPMethods, url: string, who?: User, payload?: object) => app.inject({
    method, url, ...(payload ? { payload } : {}),
    ...(who ? { headers: { authorization: `Bearer ${who.sessionToken}` } } : {}),
  });

  async function user(): Promise<User> {
    const result = await send("POST", "/v1/accounts", undefined, {
      installId: randomUUID(), handle: `f302_moth_${++counter}`, clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    });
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
    await sleep(100);
    return { events, consent: () => events.flatMap((e) => e.type === "consent.updated" ? [e.state as Pair] : []) };
  }

  async function warmFriends(a: User, b: User): Promise<string> {
    const request = FriendRequest.parse((await send("POST", "/v1/friend-requests", a,
      { to: b.accountId, introPromptId: "new_here" })).json());
    await send("POST", `/v1/friend-requests/${request.id}/actions`, b, { requestId: request.id, action: "accept" });
    const list = (await send("GET", "/v1/friendships", a)).json<{ items: Friendship[] }>();
    const id = Friendship.parse(list.items.find((f) => f.friend === b.accountId)).id;
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    for (const who of [a, b]) {
      await send("POST", `/v1/friendships/${id}/messages`, who, { friendshipId: id, text: "hello" });
    }
    return id;
  }

  const consent = async (who: User, id: string, enabled?: boolean): Promise<Pair> => {
    const reply = await send(enabled === undefined ? "GET" : "PUT", `/v1/friendships/${id}/call-consent`, who,
      enabled === undefined ? undefined : { friendshipId: id, enabled });
    expect(reply.statusCode).toBe(200);
    return CallConsentState.parse(reply.json()) as Pair;
  };

  // Mutant m02 (friend event sent without marking it): the viewer holds the event's revision, the server forgets it,
  // and after the friend's revoke the resync read comes back LOWER than the event, so the client keeps "mutual".
  it("after a delivered friend event and a revoke, the resync read is above the event and the client converges", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const shown = await consent(v, id, true);
    const wv = await watch(v);
    await consent(f, id, true);
    await expect.poll(() => wv.consent().length).toBe(1);
    const event = wv.consent()[0]!;
    expect(event).toMatchObject({ mine: true, mutual: true, revision: shown.revision + 1 });
    await consent(f, id, false);
    const resync = await consent(v, id);
    expect(resync).toMatchObject({ mine: true, mutual: false, revision: event.revision + 1 });
    // What a revision-ordered client ends with equals the server's value.
    const held = [shown, event, resync].reduce((best, pair) => pair.revision > best.revision ? pair : best);
    expect(key(held)).toBe(key(resync));
  }, 20_000);

  // Mutant m03 (friend job marks a stale pair): the job runs after the friend's revoke. It must drop the event
  // unmarked; marking (r+1, mutual) and then refusing to send leaves a +2 gap with the same value (D-091 fact 1).
  // The four delivery workers are held by sends whose session-row lock the test holds, so the friend job is
  // deterministically still queued when the revoke commits.
  it("a friend job that runs after the revoke is dropped unmarked (no gap on the viewer's next read)", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const shown = await consent(v, id, true);
    const wv = await watch(v);
    const blockers = await Promise.all(Array.from({ length: 4 }, () => user()));
    await Promise.all(blockers.map((who) => watch(who)));

    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM sessions WHERE account_id = ANY($1) FOR UPDATE",
        [blockers.map((who) => who.accountId)]);
      // One call_settings.updated per blocker: four queued sends that wait on the held session rows (< 3 s timeout).
      await Promise.all(blockers.map((who) => send("PUT", "/v1/me/call-settings", who,
        { receiveCalls: false, quietHours: null })));
      await sleep(150);
      await consent(f, id, true); // mutual; the friend job for V is queued behind the blocked workers
      await consent(f, id, false); // silent revoke commits before the job runs
    } finally {
      await holder.query("COMMIT");
      holder.release();
    }
    await sleep(600);
    expect(wv.consent()).toEqual([]); // the job ran after the revoke (and sent nothing)
    expect(await consent(v, id)).toEqual(shown); // FAILS under m03: revision shown + 2, same value
  }, 20_000);
});
