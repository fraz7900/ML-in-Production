/** T-039 S4.2a: two test phones with the app's real call runtime and fake native parts, against a small fake server. */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { createCallPanel } from "../dev/callPanel";
import { createLineWriter } from "../dev/harnessLine";
import { createReport } from "../dev/harnessReport";
import { ApiError } from "../src/api/errors";
import { createAudioQueue } from "../src/calls/audioQueue";
import { callRuntimeFor } from "../src/calls/callScope";
import { NATIVE_CAPTURE_ENABLED } from "../src/calls/captureConfig";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../test-support/mediaFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1_000);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function world(capture: { captureEnabled?: boolean } = { captureEnabled: true }) {
  const buses = new Map<AccountId, EventBus>();
  let friends = true;
  let call: Call | null = null;
  let calls = 0;
  const publish = (to: AccountId[], event: object) => queueMicrotask(() => to.forEach((id) => buses.get(id)!.publish({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event } as ServerEvent)));
  const end = (state: Call["state"], type: string) => {
    call = { ...call!, state };
    publish([A, B], { type, callId: call.id, reason: "hangup" });
  };

  const send = (me: AccountId) => async (spec: { method: string; path: string; body?: unknown }) => {
    if (spec.path === "/v1/calls") {
      if (!friends) throw new ApiError("not_found", 404);
      calls += 1;
      const id = `${CALL_ID.slice(0, -1)}${calls}`;
      call = makeCall({ id, caller: me, callee: me === A ? B : A, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never);
      publish([call.callee as AccountId], { type: "call.ringing", call });
    } else if (spec.path.endsWith("/token")) {
      return { token: "jwt", serverUrl: "ws://127.0.0.1:17880", expiresAt: new Date(Date.now() + 30_000).toISOString() };
    } else if (spec.path.endsWith("/actions")) {
      const { action } = spec.body as { action: string };
      if (action === "accept") {
        call = { ...call!, state: "accepted" };
        publish([A, B], { type: "call.accepted", callId: call.id });
        return { call, acceptedByThisSession: true };
      }
      if (action === "decline") end("declined", "call.declined");
      else if (action === "cancel") end("cancelled", "call.cancelled");
      else end("ended", "call.ended");
    }
    return { call: call!, acceptedByThisSession: undefined };
  };

  const phone = (me: AccountId) => {
    const log: string[] = [];
    const rooms: FakeRoom[] = [];
    const mic = new FakeCapture(log);
    const bus = new EventBus();
    buses.set(me, bus);
    const api = {
      // As the real client: the consent read is a `send`, and an aborted request fails like a lost connection.
      send: async (spec: { method: string; path: string; body?: unknown; signal?: AbortSignal }): Promise<unknown> => {
        if (!spec.path.endsWith("/call-consent")) return send(me)(spec);
        const aborted = new Promise<never>((_resolve, reject) => spec.signal?.addEventListener("abort", () => reject(new ApiError("network", 0))));
        return Promise.race([api.getCallConsent(), aborted]);
      },
      block: async (): Promise<void> => {
        friends = false;
        if (call !== null && (call.state === "ringing" || call.state === "accepted")) end("ended", "call.ended");
      },
      getCallConsent: async () => {
        if (!friends) throw new ApiError("not_found", 404);
        return { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true };
      },
    };
    const scope = new SessionScope({ api: api as never, bus });
    const native = {
      audio: createAudioQueue(new FakeAudioBridge(log)),
      capture: mic,
      createRoom: () => (rooms.push(new FakeRoom(log)), rooms.at(-1)!),
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
    };
    const runtime = callRuntimeFor(scope, { selfId: me, environment: "test", native, acceptEnabled: true, ...capture })!;
    const friendship = { id: FRIENDSHIP, friend: me === A ? B : A, friendHandle: "x", since: "" } as never;
    const panel = createCallPanel({ api: api as never, runtime, friendship });
    const stop = panel.start();
    const { controller } = runtime;
    return {
      api, friendship, panel, controller, rooms, mic, scope, runtime, stop,
      view: () => panel.getSnapshot(),
      state: () => controller.snapshot(),
      accept: () => controller.accept(controller.snapshot().gen, controller.snapshot().callId!),
      end: () => controller.hangUp(controller.snapshot().gen, controller.snapshot().callId!),
      close: () => controller.dismiss(controller.snapshot().gen),
    };
  };
  const phones = { a: phone(A), b: phone(B) };
  await settle();
  return phones;
}

async function connect({ a, b }: Awaited<ReturnType<typeof world>>) {
  a.panel.call();
  await settle();
  b.accept();
  await wait(1);
  for (const phone of [a, b]) phone.rooms.at(-1)!.setPeer(true); // each is now in the other's room
  await settle();
}

import { ApiClient } from "../src/api/client";

/** The panel with the app's real ApiClient over a fetch that behaves as Expo's: an abort rejects a waiting request and a waiting body. */
async function withClient() {
  const w = await world();
  w.a.stop();
  type Mode = "yes" | "hang" | "hangBody" | "gone" | "proxy404" | "down" | "busy" | "extraKey";
  let mode: Mode = "yes";
  const asked: { url: string; method: string; at: number }[] = [];
  let out = 0;
  let most = 0;
  const started = Date.now();
  const reply = (status: number, body: unknown) => ({ ok: status < 300, status, headers: new Headers(), text: async () => (typeof body === "string" ? body : JSON.stringify(body)) }) as unknown as Response;
  const fetchImpl = (async (url: string, init: { method: string; signal?: AbortSignal }) => {
    asked.push({ url, method: init.method, at: Math.round((Date.now() - started) / 1_000) });
    most = Math.max(most, (out += 1));
    const aborted = new Promise<never>((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    aborted.catch(() => undefined);
    const now = mode;
    try {
      if (now === "hang") return await aborted;
      if (now === "down") throw new TypeError("Network request failed");
      if (now === "gone") return reply(404, { error: "not_found" });
      if (now === "proxy404") return reply(404, "<html>not here</html>");
      if (now === "busy") return reply(503, { error: "internal" });
      const yes = { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true };
      if (now === "hangBody") return { ...reply(200, yes), ok: true, status: 200, text: () => aborted } as unknown as Response;
      return reply(200, now === "extraKey" ? { ...yes, later: 1 } : yes);
    } finally {
      out -= 1;
    }
  }) as unknown as typeof fetch;
  const client = new ApiClient({ baseUrl: "http://127.0.0.1:3000", getToken: () => "token", fetchImpl } as never);
  const panel = createCallPanel({ api: client, runtime: w.a.runtime, friendship: w.a.friendship });
  const stop = panel.start();
  await settle();
  return { w, panel, stop, asked, set: (next: Mode) => (mode = next), most: () => most, view: () => panel.getSnapshot() };
}

test("the real client: one GET to the consent path, then Call; an unknown key in the answer does not matter", async () => {
  const p = await withClient();
  expect(p.asked[0]).toMatchObject({ url: `http://127.0.0.1:3000/v1/friendships/${FRIENDSHIP}/call-consent`, method: "GET" });
  expect(p.view().canCall).toBe(true);
  p.set("extraKey");
  await wait(4);
  expect(p.view()).toMatchObject({ canCall: true, refused: false });
  p.stop();
});

test.each(["hang", "hangBody"] as const)("%s: cancelled after 15 s, one at a time, and it recovers", async (mode) => {
  const p = await withClient();
  p.set(mode);
  await wait(4);
  const before = p.asked.length;
  await wait(12);
  expect(p.asked.length).toBe(before); // still the same one
  await wait(8);
  expect(p.asked.length).toBe(before + 1);
  p.set("yes");
  await wait(20);
  expect(p.view()).toMatchObject({ canCall: true, checking: null });
  expect(p.most()).toBe(1);
  p.stop();
});

test("only the server's own not_found takes Call away; a cut cable, a busy server or a proxy's page does not", async () => {
  const p = await withClient();
  for (const mode of ["down", "busy", "proxy404"] as const) {
    p.set(mode);
    await wait(7);
    expect([mode, p.view().canCall, p.view().refused]).toEqual([mode, true, false]);
  }
  p.set("gone");
  await wait(4);
  expect(p.view()).toMatchObject({ canCall: false, refused: true });
  p.stop();
});

test("after a call that ended while the cable is out: it says that it is still checking, and recovers", async () => {
  const p = await withClient();
  await connect(p.w);
  p.set("down");
  p.w.a.end();
  await wait(1);
  p.w.a.close();
  expect(p.view()).toMatchObject({ canCall: false, checking: "yes" });
  await wait(12);
  expect(p.view()).toMatchObject({ canCall: false, checking: "long" });
  p.set("yes");
  await wait(4);
  expect(p.view()).toMatchObject({ canCall: true, checking: null });
  p.stop();
});
