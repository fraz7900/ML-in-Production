// S2a, question 1: at the moment of the 403, in every state of a call, is the microphone off and the room left, once?
import { randomUUID } from "expo-crypto";
import { AppState } from "react-native";

import { CALL_ID, callEvent } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, FRIENDSHIP, INSTALL_ID, callAt, deferred, flush, forbidden, incoming, jsonResponse, ringing, roomToken, world, type World } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../../projects/yaarian/apps/mobile/src/calls/captureConfig", () => ({ NATIVE_CAPTURE_ENABLED: true }));
jest.mock("../../projects/yaarian/apps/mobile/src/calls/rollout", () => ({ CALL_ACCEPT_ENABLED: true, CALL_START_ENABLED: true, PRACTICE_SCREENS_ENABLED: true }));

beforeEach(() => {
  (randomUUID as jest.Mock).mockReturnValue(INSTALL_ID);
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
});
afterEach(() => jest.restoreAllMocks());

const CREATE = "POST /v1/calls";
const GET = `GET /v1/calls/${CALL_ID}`;
const ACT = `POST /v1/calls/${CALL_ID}/actions`;
const TOKEN = `POST /v1/calls/${CALL_ID}/token`;
const row = (w: World, state: string, mine = true) => ({ ...(mine ? callAt(w.clock) : incoming(w.clock)), state });
const phase = (w: World) => w.calls()!.controller.snapshot().phase;

async function outgoing(w: World, state = "accepted") {
  w.answers.set(CREATE, () => jsonResponse(row(w, state)));
  w.answers.set(GET, () => jsonResponse(row(w, state)));
  if (!w.answers.has(TOKEN)) w.answers.set(TOKEN, roomToken);
  w.calls()!.controller.start(FRIENDSHIP, FRIEND);
  await flush();
}
type Late = () => void;
const STATES: Record<string, { expects: string; arrange: (w: World) => Promise<Late | void> }> = {
  "starting, the server has not answered": { expects: "outgoingStarting", arrange: async (w) => { const g = w.hold(CREATE); w.calls()!.controller.start(FRIENDSHIP, FRIEND); await flush(); return () => g.resolve(jsonResponse(row(w, "ringing"))); } },
  "starting, answered as accepted afterwards": { expects: "outgoingStarting", arrange: async (w) => { const g = w.hold(CREATE); w.calls()!.controller.start(FRIENDSHIP, FRIEND); await flush(); return () => g.resolve(jsonResponse(row(w, "accepted"))); } },
  "ringing out": { expects: "outgoingRinging", arrange: (w) => outgoing(w, "ringing") },
  "ringing in": { expects: "incomingRinging", arrange: async (w) => { w.answers.set(GET, () => jsonResponse(row(w, "ringing", false))); w.calls(); w.scope().bus.publish(ringing(incoming(w.clock))); await flush(); } },
  "accepting, the server has not answered": { expects: "accepting", arrange: async (w) => {
    w.answers.set(GET, () => jsonResponse(row(w, "ringing", false)));
    const c = w.calls()!.controller; w.scope().bus.publish(ringing(incoming(w.clock))); await flush();
    const g = w.hold(ACT); c.accept(c.snapshot().gen, CALL_ID); await flush();
    return () => g.resolve(jsonResponse({ ...row(w, "accepted", false), acceptedByThisSession: true }));
  } },
  "joining, the audio session starts": { expects: "joining", arrange: async (w) => { const g = deferred<never>(); const real = w.audio.start; w.audio.start = (c) => { void real(c); return g.promise; }; await outgoing(w); return () => g.resolve({ applied: true, sessionActive: true, route: "default" } as never); } },
  "joining, no room token yet": { expects: "joining", arrange: async (w) => { const g = w.hold(TOKEN); await outgoing(w); return () => g.resolve(roomToken()); } },
  "joining, the room connects": { expects: "joining", arrange: async (w) => { w.roomSetup.change = (r) => (r.holdConnect = true); await outgoing(w); expect(w.rooms[0]!.pendingConnect).not.toBeNull(); return () => w.rooms[0]!.pendingConnect!.resolve(undefined); } },
  "in the room, the phone asks for the microphone": { expects: "active", arrange: async (w) => { w.capture.holdPermission = true; await outgoing(w); return () => w.capture.pendingPermission!.resolve("granted"); } },
  "in the room, the microphone opens": { expects: "active", arrange: async (w) => { w.capture.holdAcquire = true; await outgoing(w); return () => w.capture.pendingAcquire!.resolve(w.capture.tracks[0]!); } },
  "in the room, the microphone is being published": { expects: "active", arrange: async (w) => { w.roomSetup.change = (r) => (r.holdPublish = true); await outgoing(w); return () => void w.rooms[0]!.completePublish(); } },
  "connected, both there": { expects: "active", arrange: async (w) => { w.roomSetup.change = (r) => (r.hasPeer = true); await outgoing(w); expect(w.calls()!.controller.snapshot().connected).toBe(true); } },
  "connected, muted": { expects: "active", arrange: async (w) => { await outgoing(w); await flush(); } },
  "ended already": { expects: "ended", arrange: async (w) => { await outgoing(w); w.answers.set(ACT, () => jsonResponse(row(w, "ended"))); const s = w.calls()!.controller.snapshot(); w.calls()!.controller.hangUp(s.gen, s.callId); await flush(); } },
};

const table: Record<string, unknown> = {};
afterAll(() => process.stderr.write(`CALL ${JSON.stringify(table, null, 1)}\n`));

describe.each(Object.entries(STATES))("%s", (name, { expects, arrange }) => {
  it.each(["another request is refused", "a request of the call itself is refused"])("%s", async (how) => {
    const w = await world();
    const late = await arrange(w);
    expect(phase(w)).toBe(expects);
    const calls = w.calls()!;
    const snapshots: string[] = [];
    calls.controller.subscribe((s) => snapshots.push(s.phase));
    const endedBefore = w.log.filter((l) => l === "room:disconnect").length;
    const at0 = w.log.length;
    let seenLog: string[];
    let at: number;
    if (how.startsWith("another")) {
      const { seen, at: n } = await w.refused();
      at = n;
      expect(seen.barred).toBe(true);
      // Off, or not handed over yet: then the opening itself is broken off.
      expect(seen.tracks.every((t) => t === "off") || w.capture.acquires[0]!.signal.aborted).toBe(true);
      expect(seen.rooms.every((r) => r.startsWith("out"))).toBe(true);
      seenLog = seen.log.slice(at0);
    } else {
      w.answers.set(GET, forbidden); w.answers.set(ACT, forbidden);
      w.server.barred = true;
      at = w.sent.length + 1;
      calls.controller.refresh();
      const polled = w.sent.length === at;
      if (!polled) return void (table[`${name} / own request`] = "no request of its own here");
      await flush();
      expect(w.auth.getView().barred).not.toBeNull();
      seenLog = w.log.slice(at0);
    }
    const entered = w.log.includes("room:connect") && endedBefore === 0;
    late?.();
    await flush();
    // Late events of the old session, and two minutes of its timers.
    w.scope().bus.publish(callEvent("call.accepted"));
    w.scope().bus.publish(ringing(incoming(w.clock, { id: "call_EEEEEEEEEEEEEEEEEEEEEE" as never })));
    await w.pass(120_000);
    const after = w.lines(at);
    table[`${name} / ${how.startsWith("another") ? "other" : "own"} request`] = [seenLog.filter((l) => !l.startsWith("net:GET /v1/friends")), after, snapshots];
    expect(after).toEqual(["GET /v1/account/status"]);
    expect(w.capture.tracks.every((t) => !t.live)).toBe(true);
    expect(w.rooms.every((r) => !r.connected)).toBe(true);
    // Left once. The room that was still connecting is left once more if it connects after all.
    const left = w.log.filter((l) => l === "room:disconnect").length;
    expect(left).toBe(name.includes("the room connects") ? 2 : entered || endedBefore === 1 ? 1 : 0);
    expect(w.log.filter((l) => l === "audio:stop").length).toBeLessThanOrEqual(1);
    expect(w.log.filter((l) => l.startsWith("audio:start")).length).toBeLessThanOrEqual(1);
    expect(w.calls()).toBeNull();
    // Lifted: a new, empty call runtime, and nothing of the old call comes back.
    w.server.barred = false; w.server.status = () => jsonResponse({ status: "active" });
    await w.auth.checkAccount();
    expect(w.auth.getView().barred).toBeNull();
    expect(w.calls()!.controller.snapshot().phase).toBe("idle");
    expect(w.calls()).not.toBe(calls);
  });
});
