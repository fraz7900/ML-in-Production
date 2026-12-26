// Review only, T-052 A7f and A7f2, real React: the hole in the search list, what is said under a call, and the touches
// (303) by a finger on React Native's own Pressable. Rows that are red are findings.
import * as React from "react";
import { AccountId } from "@yaarian/shared";
import { AppState } from "react-native";

import { AppRoot } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/App";
import { callRuntimeFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/calls/callScope";
import { appOwnerFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { PracticeCard } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/PracticeCard";
import { PracticeReport } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/PracticeReport";
import { CHAT_GONE_TEXT, PROFILE_GONE_TEXT } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/goneTexts";
import { req } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/askHarness";
import { callEvent } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIENDSHIP, ME, makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { memoryStorage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { FRIEND, INSTALL_ID, KEY, ORIGINS, PROFILE, Socket, fakes, jsonResponse, no, reach, said, sessionOf, unfake } from "./app";
import { mount } from "./mount";
import { incoming, ringing, world } from "./world";

let fronts: ((state: string) => void)[] = [];
const begin = (os: "ios" | "android" = "ios") => {
  fakes(os); fronts = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (s: string) => void) => { fronts.push(heard); return { remove: () => void (fronts = fronts.filter((one) => one !== heard)) }; }) as never);
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
};
afterEach(() => { jest.useRealTimers(); unfake(); });
const settle = async () => { for (let n = 0; n < 4; n += 1) await new Promise((r) => setImmediate(r)); };
const step = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); await settle(); };
const person = (n: number) => ({ accountId: AccountId.parse(`acct_${String(n).padStart(22, "P")}`), handle: `person_${n}`, interests: ["music"], languages: ["en"] });

async function phone() {
  const answers = new Map<string, (query: URLSearchParams) => Response>(); let slow = 50;
  const good = (line: string, body: unknown) => void answers.set(line, () => jsonResponse(body));
  good("GET /v1/me/profile", PROFILE); good("GET /v1/catalog", { interests: ["music"], languages: ["en"] });
  good("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
  good(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  good("GET /v1/account/status", { status: "active" }); good("POST /v1/session/renew", { expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() });
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const [path, query = ""] = url.slice(ORIGINS.http.length).split("?");
    const answer = answers.get(`${init.method} ${path}`)?.(new URLSearchParams(query)) ?? jsonResponse({ items: [] });
    const wait = slow; return new Promise<Response>((resolve) => setTimeout(() => resolve(answer), wait));
  }) as unknown as typeof fetch;
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const s = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  await step(200); const socket = Socket.all.at(-1)!; socket.open = true; socket.onopen?.(); await step(10_000);
  const front = async () => { [...fronts].forEach((heard) => heard("active")); await settle(); };
  const press = async (label: string) => { s.tap(label); await step(60); };
  const card = async (name: string) => { s.hosts().find((h) => typeof h.props.onClick === "function" && s.words(h).slice(1).startsWith(name))!.props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} }); await step(60); };
  return { s, answers, good, owner, front, press, card, slow: (ms: number) => void (slow = ms) };
}

test("search: 'Show more' was tapped, the app went away and came back: no pages are missing in the middle", async () => {
  begin(); const p = await phone();
  p.answers.set("GET /v1/discovery", (query) => { const page = Number((query.get("cursor") ?? "c0").slice(1)); return jsonResponse({ items: [0, 1, 2].map((n) => person(page * 3 + n)), nextCursor: page < 5 ? `c${page + 1}` : null }); });
  const shown = () => [...new Set(p.s.text().match(/person_\d+(?=You both)/g) ?? [])].map((one) => Number(one.slice(7)));
  await p.press("Find friends"); await p.press("music"); await p.press("Browse"); await p.press("Show more"); await p.press("Show more");
  expect(shown()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  p.slow(5_000); p.s.tap("Show more"); await settle(); // page 4 takes five seconds
  p.slow(50); await p.front(); await step(3_000); console.log("after the return:", shown().join(","));
  await step(3_000); console.log("after page 4 has come:", shown().join(","));
  await p.press("Show more"); console.log("after one more:", shown().join(","));
  const now = shown(); p.s.render(null);
  expect(now).toEqual(Array.from({ length: now.length }, (_, n) => n));
});

describe.each(["ios", "android"] as const)("289 on %s", (os) => {
  test.each(["chat", "profile"] as const)("the open %s ends beneath a ringing call: said once, when it is seen, and never again", async (what) => {
    begin(os); const p = await phone(); const TEXT = what === "chat" ? CHAT_GONE_TEXT : PROFILE_GONE_TEXT;
    if (what === "chat") await p.press("calm_fox");
    else { p.good("GET /v1/discovery", { items: [person(1)], nextCursor: null }); await p.press("Find friends"); await p.press("music"); await p.press("Browse"); await p.card("person_1"); }
    const w = await world(); const { bus } = p.owner.scopes.current()!;
    const calls = callRuntimeFor(p.owner.scopes.current()!, { selfId: ME, environment: "test" })!;
    const ring = async (id?: string) => {
      const live = { ...incoming(w.clock), ...(id === undefined ? {} : { id }), ringExpiresAt: new Date(Date.now() + 50_000).toISOString() };
      p.good(`GET /v1/calls/${live.id}`, live); bus.publish(ringing(live as never)); await step(100);
      expect(calls.controller.snapshot().phase).toBe("incomingRinging"); return live;
    };
    const end = async (live: { id: string }) => { p.good(`GET /v1/calls/${live.id}`, { ...live, state: "cancelled" }); bus.publish(callEvent("call.cancelled", live.id as never)); await step(700); if (p.s.button("Close") !== undefined) await p.press("Close"); };
    const live = await ring(); said.length = 0;
    if (what === "chat") { p.good("GET /v1/friendships", { items: [] }); p.answers.set(`GET /v1/friendships/${FRIENDSHIP}/messages`, () => no(404, "not_found")); }
    else p.answers.set(`GET /v1/profiles/${person(1).accountId}`, () => no(404, "not_found"));
    await p.front(); await step(3_000);
    const times = () => said.filter((one) => one === TEXT).length;
    const heard = [times()]; const there = [p.s.text().includes(TEXT)];
    await end(live); heard.push(times()); there.push(p.s.text().includes(TEXT));
    const lives = reach(p.s, os).lives.includes(TEXT);
    await p.front(); await step(3_000); heard.push(times());
    const errors = [...p.s.errors]; p.s.render(null);
    expect({ heard, there, lives, errors }).toEqual({ heard: os === "ios" ? [0, 1, 1] : [0, 0, 0], there: [false, true], lives: true, errors: [] });
  });
});

const touchEvent = () => ({ persist() {}, currentTarget: { measure() {} }, nativeEvent: { pageX: 40, pageY: 50 } });
const down = (s: ReturnType<typeof mount>, label: string) => {
  const { props } = s.button(label)!; const e = touchEvent(); props.onStartShouldSetResponder(); props.onResponderGrant(e);
  return { up: async () => { props.onResponderRelease(e); await step(200); }, away: async () => { props.onResponderTerminate(e); await step(200); } };
};
const reader = async (s: ReturnType<typeof mount>, label: string) => { s.tap(label); await step(10); };

describe("303 by a finger", () => {
  const open = () => {
    begin(); const done: string[] = []; let heard: () => void = () => undefined;
    let snapshot = { card: req({ requester: FRIEND, recipient: ME }), name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
    const door = { yes: (id: string) => done.push(`yes ${id}`), notNow: (id: string) => done.push(`no ${id}`), microphone: async () => true, dismiss: () => undefined, cancel: () => undefined, snapshot: () => snapshot, subscribe: (next: () => void) => ((heard = next), () => undefined) };
    const s = mount(React.createElement(PracticeCard, { door: door as never, onReport: () => void done.push("report") }));
    return { s, done, change: async (next: object) => { snapshot = { ...snapshot, ...next }; heard(); await step(0); } };
  };
  test.each(["Yes, start the call", "Not now"])("'%s': begun inside and lifted after does nothing, the next counts; dragged away leaves nothing", async (label) => {
    const t = open(); await step(500);
    const finger = down(t.s, label); await step(900); await finger.up(); expect(t.done).toEqual([]);
    await down(t.s, label).away(); await reader(t.s, label); expect(t.done).toHaveLength(1);
    t.s.render(null);
    const u = open(); await step(500); await down(u.s, label).away(); await step(2_000); await reader(u.s, label); expect(u.done).toHaveLength(1); u.s.render(null);
    const v = open(); await step(1_500); await down(v.s, label).up(); expect(v.done).toHaveLength(1); v.s.render(null);
  });
  test("a line comes above the answers while the finger is down: no answer, and 'Report or block' waits too", async () => {
    for (const label of ["Yes, start the call", "Not now", "Report or block"]) {
      const t = open(); await step(1_500); const finger = down(t.s, label); await t.change({ inCall: true }); await step(1_500); await finger.up();
      expect([label, t.done]).toEqual([label, []]); await down(t.s, label).up(); expect(t.done).toHaveLength(1); t.s.render(null);
    }
  });
  test("a long press of three seconds on a card that stands counts", async () => {
    const t = open(); await step(1_500); const finger = down(t.s, "Not now"); await step(3_000); await finger.up(); expect(t.done).toHaveLength(1); t.s.render(null);
  });
  test("the panel's Block: the second tap of a double tap, begun inside and held past the second", async () => {
    begin(); const blocked: string[] = [];
    const outbox = new Proxy({}, { get: (_, name) => (name === "draft" ? () => "" : name === "subscribe" || name === "onSent" ? () => () => undefined : name === "getReportOnWay" ? () => false : name === "started" ? () => 1 : () => undefined) });
    const reporting = { api: {}, outbox, blockPeer: async (id: string) => { blocked.push(id); return "ok"; }, open: null, set: () => undefined };
    const s = mount(React.createElement(PracticeReport, { reporting: reporting as never, reported: { requestId: "r", accountId: FRIEND, name: "calm_fox" } as never, covered: () => false }));
    await step(300); const finger = down(s, "Block"); await step(1_000); await finger.up(); expect(blocked).toEqual([]);
    await down(s, "Block").up(); expect(blocked).toEqual([FRIEND]); expect(s.errors).toEqual([]); s.render(null);
  });
});
