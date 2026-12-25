// S2a, question 2: a practice request, a yes, a join and an "End" that are on their way at the moment of the 403.
import { randomUUID } from "expo-crypto";
import { AppState } from "react-native";

import { PATHS } from "../../projects/yaarian/apps/mobile/src/api/endpoints";
import { CALL, ID, req } from "../../projects/yaarian/apps/mobile/test-support/askHarness";
import { FRIEND, INSTALL_ID, ME, flush, jsonResponse, roomToken, world, type World } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../../projects/yaarian/apps/mobile/src/calls/captureConfig", () => ({ NATIVE_CAPTURE_ENABLED: true }));
jest.mock("../../projects/yaarian/apps/mobile/src/calls/rollout", () => ({ CALL_ACCEPT_ENABLED: true, CALL_START_ENABLED: true, PRACTICE_SCREENS_ENABLED: true }));
beforeEach(() => {
  (randomUUID as jest.Mock).mockReturnValue(INSTALL_ID);
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
});
afterEach(() => jest.restoreAllMocks());

const CHOICE = { to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short" } as never;
const POST = `POST ${PATHS.talkRequests}`, LIST = `GET ${PATHS.talkRequests}`, OWN = `GET ${PATHS.myPractice}`;
const ONE = `GET ${PATHS.talkRequest(ID as never)}`, ACT = `POST ${PATHS.talkRequestAction(ID as never)}`;
const READ = `GET /v1/calls/${CALL}`, END = `POST /v1/calls/${CALL}/actions`, TOKEN = `POST /v1/calls/${CALL}/token`;
const callOf = (mine: boolean, state = "accepted", own = true) => jsonResponse({
  id: CALL, kind: "practice", requestId: ID, caller: mine ? ME : FRIEND, callee: mine ? FRIEND : ME, language: "ur", state,
  createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z", ...(state === "accepted" ? { acceptedByThisSession: own } : {}),
});
const theirs = (over = {}) => req({ requester: FRIEND as never, recipient: ME as never, ...over });
const event = (w: World, request: unknown) => w.scope().bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request } as never);

function open(w: World) {
  w.answers.set(OWN, () => jsonResponse({ state: "ready", requestsOn: true }));
  w.answers.set(POST, () => jsonResponse(req()));
  w.answers.set(ONE, () => jsonResponse(req()));
  w.answers.set(READ, () => callOf(true));
  w.answers.set(TOKEN, roomToken);
  w.answers.set(`GET /v1/profiles/${FRIEND}`, () => jsonResponse({ id: FRIEND, handle: "kite_runner", interests: [], languages: ["ur"] }));
}
async function asked(w: World, accepted = false) {
  open(w);
  expect(w.practice()!.ask(CHOICE)).toBe(true);
  await flush();
  if (accepted) event(w, req({ status: "accepted", callId: CALL as never }));
  await flush();
}
async function card(w: World) {
  open(w);
  w.answers.set(LIST, () => jsonResponse({ items: [theirs()] }));
  w.practice();
  await flush();
  expect(w.practice()!.answer.snapshot().card).not.toBeNull();
}
type Late = () => void;
const phaseOf = (w: World) => `${w.practice()!.snapshot().phase}/${w.practice()!.answer.snapshot().connecting}/${w.calls()!.controller.snapshot().phase}`;
const STATES: Record<string, (w: World) => Promise<Late | void>> = {
  "asking: the request is being sent": async (w) => { open(w); w.practice(); await flush(); const g = w.hold(POST); w.practice()!.ask(CHOICE); await flush(); return () => g.resolve(jsonResponse(req({ status: "accepted", callId: CALL as never }))); },
  "asking: waiting for the answer": (w) => asked(w),
  "asking: accepted, the call is being read": async (w) => { const g = w.hold(READ); await asked(w).then(() => w.answers.set(READ, () => g.promise)); event(w, req({ status: "accepted", callId: CALL as never })); await flush(); return () => g.resolve(callOf(true)); },
  "asking: joining, no room token yet": async (w) => { await asked(w); const g = w.hold(TOKEN); event(w, req({ status: "accepted", callId: CALL as never })); await flush(); return () => g.resolve(roomToken()); },
  "asking: joining, the room connects": async (w) => { w.roomSetup.change = (r) => (r.holdConnect = true); await asked(w, true); return () => w.rooms[0]!.pendingConnect!.resolve(undefined); },
  "asking: in the call": (w) => asked(w, true),
  "asking: Cancel is on its way": async (w) => { await asked(w); const g = w.hold(ACT); w.practice()!.cancel(); await flush(); return () => g.resolve(jsonResponse(req({ status: "accepted", callId: CALL as never }))); },
  "asking: cancelled while joining, End is on its way": async (w) => { await asked(w); w.hold(TOKEN); event(w, req({ status: "accepted", callId: CALL as never })); await flush(); const g = w.hold(END); w.practice()!.cancel(); await flush(); return () => g.reject(new Error("offline")); },
  "asked: a card is shown": (w) => card(w),
  "asked: yes is on its way": async (w) => { await card(w); const g = w.hold(ACT); w.practice()!.answer.yes(ID); await flush(); return () => g.resolve(callOf(false)); },
  "asked: joining, no room token yet": async (w) => { await card(w); w.answers.set(ACT, () => callOf(false)); w.answers.set(READ, () => callOf(false)); const g = w.hold(TOKEN); w.practice()!.answer.yes(ID); await flush(); return () => g.resolve(roomToken()); },
  "asked: in the call": async (w) => { await card(w); w.answers.set(ACT, () => callOf(false)); w.answers.set(READ, () => callOf(false)); w.practice()!.answer.yes(ID); await flush(); },
  "asked: not now is on its way": async (w) => { await card(w); const g = w.hold(ACT); w.practice()!.answer.notNow(ID); await flush(); return () => g.reject(new Error("offline")); },
};

const table: Record<string, unknown> = {};
afterAll(() => process.stderr.write(`PRACTICE ${JSON.stringify(table, null, 1)}\n`));

it.each(Object.entries(STATES))("%s", async (name, arrange) => {
  const w = await world();
  const late = await arrange(w);
  const before = phaseOf(w);
  const calls = w.calls()!, practice = w.practice()!, scope = w.scope(), bus = scope.bus;
  const shown: string[] = [];
  practice.subscribe((s) => shown.push(`ask:${s.phase}`));
  practice.answer.subscribe((s) => shown.push(`answer:${s.card === null ? "no card" : "card"}:${s.connecting}:${s.text === null ? "" : "TEXT"}`));
  const { seen, at } = await w.refused();
  expect(seen.barred).toBe(true);
  expect(seen.rooms.every((r) => r.startsWith("out"))).toBe(true);
  expect(seen.tracks.every((t) => t === "off")).toBe(true);
  const shownAt = shown.length;
  late?.();
  await flush();
  // What the old screens and the old socket could still do.
  bus.publish({ v: 1, eventId: "e", type: "talk.request.updated", request: req({ status: "accepted", callId: CALL as never }) } as never);
  bus.publish({ v: 1, eventId: "e", type: "talk.request.received", request: theirs({ id: `treq_${"9".repeat(22)}` }) } as never);
  practice.online(); practice.foreground();
  practice.ask(CHOICE); practice.retry(); practice.cancel(); practice.answer.yes(ID); practice.answer.notNow(ID);
  calls.controller.refresh();
  await flush();
  await w.pass(120_000);
  table[name] = [before, w.lines(at), shown];
  expect(w.lines(at)).toEqual(["GET /v1/account/status"]);
  expect(w.log.filter((l) => l === "room:disconnect").length).toBeLessThanOrEqual(name.includes("the room connects") ? 2 : 1);
  expect(w.capture.tracks.every((t) => !t.live)).toBe(true);
  expect(w.rooms.every((r) => !r.connected)).toBe(true);
  expect(shown.slice(shownAt)).toEqual([]);
  expect([w.calls(), w.practice()]).toEqual([null, null]);
  // Lifted: a new, empty practice side that reads its lists again.
  w.server.barred = false;
  w.server.status = () => jsonResponse({ status: "active" });
  w.answers.set(LIST, () => jsonResponse({ items: [] }));
  await w.auth.checkAccount();
  const from = w.sent.length;
  const fresh = w.practice()!;
  await flush();
  expect(fresh).not.toBe(practice);
  expect(fresh.snapshot().phase).toBe("none");
  expect(w.lines(from)).toEqual(expect.arrayContaining([LIST, OWN]));
  expect(w.lines(from).filter((l) => l.startsWith("POST"))).toEqual([]);
});
