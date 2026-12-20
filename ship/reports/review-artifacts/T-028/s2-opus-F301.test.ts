// F-T-028-301 reproduction (T-028 slice 2 round-1 Opus review, head c71c45b).
// Copy to projects/yaarian/services/backend/src/ and run from services/backend:
//   YAARIAN_DB_TESTS=1 npx vitest run src/s2-opus-F301.test.ts
// The friend job decides "connected" with delivery.isSubscribed(viewer). The server has no WebSocket heartbeat, so a
// socket whose peer vanished silently (network loss, NAT timeout) stays subscribed and OPEN for as long as TCP does not
// fail it. The job then marks the mutual pair as served and "sends" it into a dead socket. If the friend revokes before
// the viewer comes back, the viewer's resync read shows the same value two revisions up: D-091 fact (1), which D-093
// removes "outside a short race". A frozen TCP proxy models the dead peer; no push provider is configured (as for a
// viewer without push permission).
import { randomUUID } from "node:crypto";
import net from "node:net";

import { CallConsentState, Friendship, FriendRequest, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { EVENT_PROTOCOL } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type User = RegisterResponse;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function freezableProxy(targetPort: number) {
  let frozen = false;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((client) => {
    const upstream = net.connect(targetPort, "127.0.0.1");
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on("error", () => undefined);
    }
    client.on("data", (chunk) => { if (!frozen) upstream.write(chunk); });
    upstream.on("data", (chunk) => { if (!frozen) client.write(chunk); });
  });
  return {
    async listen(): Promise<number> {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      return (server.address() as net.AddressInfo).port;
    },
    // Nothing is forwarded or closed from now on: the server's socket stays OPEN, its writes reach nobody.
    freeze() {
      frozen = true;
      for (const socket of sockets) socket.pause();
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe.skipIf(skipDbTests)("F-T-028-301: a silently dead socket counts as connected", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port = 0;
  let counter = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db });
    port = await startServer(app, 0);
  }, 15_000);

  afterAll(async () => {
    await app?.close();
    await db?.close();
  }, 15_000);

  const send = (method: HTTPMethods, url: string, who?: User, payload?: object) => app.inject({
    method, url, ...(payload ? { payload } : {}),
    ...(who ? { headers: { authorization: `Bearer ${who.sessionToken}` } } : {}),
  });

  async function user(): Promise<User> {
    const result = await send("POST", "/v1/accounts", undefined, {
      installId: randomUUID(), handle: `f301_moth_${++counter}`, clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    });
    return RegisterResponse.parse(result.json());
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

  const consent = (who: User, id: string, enabled?: boolean) => send(enabled === undefined ? "GET" : "PUT",
    `/v1/friendships/${id}/call-consent`, who, enabled === undefined ? undefined : { friendshipId: id, enabled });
  const state = async (reply: Promise<{ json: () => unknown }>) => CallConsentState.parse((await reply).json());

  it("the friend's enable-then-revoke while the viewer's socket is dead shows up as +2 with the same value", async () => {
    const [v, f] = await Promise.all([user(), user()]);
    const id = await warmFriends(v, f);
    const shown = await state(consent(v, id, true)); // V on, F off: V confirmed (r, mine, not mutual)

    const proxy = freezableProxy(port);
    const proxyPort = await proxy.listen();
    const socket = new WebSocket(`ws://127.0.0.1:${proxyPort}/v1/events`, [EVENT_PROTOCOL, v.sessionToken]);
    const received: unknown[] = [];
    socket.addEventListener("message", (event) => received.push(JSON.parse(String(event.data))));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
    });
    await sleep(200);
    proxy.freeze(); // V's network vanishes silently; the server is not told

    expect((await consent(f, id, true)).statusCode).toBe(200); // F enables: mutual; friend job for V
    await sleep(500);
    expect((await consent(f, id, false)).statusCode).toBe(200); // F revokes silently before V is back
    await sleep(200);
    expect(received).toEqual([]); // V never received anything

    // V comes back and resyncs over REST (M1 delivery model). D-093: outside a short race, nothing beyond the value.
    const resync = await state(consent(v, id));
    expect({ mine: resync.mine, mutual: resync.mutual, warmedUp: resync.warmedUp })
      .toEqual({ mine: shown.mine, mutual: shown.mutual, warmedUp: shown.warmedUp });
    expect(resync.revision).toBe(shown.revision); // FAILS at c71c45b: shown.revision + 2 (hidden mutual period)

    socket.close();
    await proxy.close();
  }, 20_000);
});
