/** T-033 S3b, fresh second Opus r3: what the client reports for a 401 to a renewal, and what the app does with it. */
import { ApiError } from "../src/api/errors";
import { SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, iso, KEY } from "../test-support/pr200";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const seed = { ...sessionOf("A"), expiresAt: iso(BASE + 5 * DAY) };
const raw = (body: string | null, type = "application/json") => () => new Response(body, { status: 401, headers: { "Content-Type": type } });
const broken = () => {
  const response = new Response("x", { status: 401 });
  Object.defineProperty(response, "text", { value: () => Promise.reject(new TypeError("body lost")) });
  return response;
};

const FOREIGN: [string, () => Response][] = [
  ["empty", raw(null)],
  ["empty text", raw("")],
  ["html", raw("<html>Sign in to the network</html>", "text/html")],
  ["cut off json", raw('{"error":"unauthor')],
  ["body that fails while it is read", broken],
  ["json null", raw("null")],
  ["json text", raw('"unauthorized"')],
  ["json list", raw('[{"error":"unauthorized"}]')],
  ["other key", raw('{"message":"unauthorized"}')],
  ["other letter case", raw('{"error":"Unauthorized"}')],
  ["nested", raw('{"error":{"code":"unauthorized"}}')],
  ["further field (Fastify style)", raw('{"statusCode":401,"error":"Unauthorized","message":"x"}')],
  ["further field, our word", raw('{"error":"unauthorized","message":"x"}')],
  ["oauth", raw('{"error":"invalid_token"}')],
  ["another code of ours", raw('{"error":"not_found"}')],
  ["too long", raw(JSON.stringify({ error: "unauthorized", pad: "x".repeat(3 * 1024 * 1024) }))],
];

// S3d, turned (384): the failure carried the status 401. The client now reports such an answer as an unreachable server.
test.each(FOREIGN)("a 401 that is not ours (%s): reported as unreachable, and the sign-in stays", async (_name, reply) => {
  const h = app({ seed, reply: async () => reply() });
  const failure: unknown = await h.client.forSession(seed.sessionToken, { onUnauthorized: () => undefined }).renewSession().catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(ApiError);
  expect(failure).toMatchObject({ code: "network", status: 0 });
  await h.auth.load();
  await flush();
  expect(h.auth.getView().state.kind).toBe("signedIn");
  expect(h.storage.data.has(KEY)).toBe(true);
});

test("our server's 401 ends the sign-in at the first renewal, in memory and on the phone", async () => {
  const h = app({ seed, reply: async () => jsonResponse({ error: "unauthorized" }, 401) });
  await h.auth.load();
  await flush();
  await h.auth.settled();
  expect(h.auth.getView().state.kind).toBe("signedOut");
  expect(h.storage.data.has(KEY)).toBe(false);
  expect(h.owner.current()).toBeNull();
});

test("a proxy's 401 first, ours at the next check: ended 16 seconds later without a trigger", async () => {
  let sent = 0;
  const h = app({ seed, reply: async () => (++sent === 1 ? raw("<html/>")() : jsonResponse({ error: "unauthorized" }, 401)) });
  await h.auth.load();
  await flush();
  h.clock.advance(16_000);
  await flush();
  await h.auth.settled();
  expect(h.auth.getView().state.kind).toBe("signedOut");
});

test("the word itself from somebody else is not told apart (limit)", async () => {
  const h = app({ seed, reply: async () => raw('{"error":"unauthorized"}')() });
  await h.auth.load();
  await flush();
  expect(h.auth.getView().state.kind).toBe("signedOut");
});

// S3c repairs 425: the reviewer's test showed the old behaviour (no notice).
test("425 sign-out: a proxy's 401 to the DELETE does not count as confirmed", async () => {
  const h = app({ seed, reply: async (sent) => (sent.method === "DELETE" ? raw("<html/>")() : jsonResponse({ expiresAt: iso(BASE + 365 * DAY) }, 200)) });
  await h.auth.load();
  await flush();
  await h.auth.signOut();
  expect(h.auth.getView().state.kind).toBe("signedOut");
  expect(h.auth.getView().error).toBe(SIGN_OUT_UNCONFIRMED_TEXT);
});

test("a longer sign-in from the server (two years): attempts while the app is used for eight hours, a trigger a minute", async () => {
  const h = app({ seed, reply: async () => jsonResponse({ expiresAt: iso(h.clock.nowMs + 730 * DAY) }, 200) });
  await h.auth.load();
  await flush();
  for (let minute = 0; minute < 480; minute += 1) {
    h.clock.advance(60_000);
    h.auth.onForeground();
    await flush();
  }
  expect(h.renewals()).toBe(9); // one an hour
});

test("an outage of ten minutes with a trigger every second: at most four in any 60 seconds, none at once", async () => {
  const times: number[] = [];
  let open = 0;
  let most = 0;
  const h = app({
    seed,
    reply: async () => {
      times.push(h.clock.nowMs);
      open += 1;
      most = Math.max(most, open);
      await Promise.resolve();
      open -= 1;
      return new Response(null, { status: 503 });
    },
  });
  await h.auth.load();
  await flush();
  for (let second = 0; second < 600; second += 1) {
    h.clock.advance(1000);
    h.auth.onForeground();
    await flush();
  }
  const busiest = Math.max(...times.map((start) => times.filter((at) => at >= start && at < start + 60_000).length));
  expect({ busiest, most }).toEqual({ busiest: 4, most: 1 });
});
