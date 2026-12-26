// Review only, T-052 A7f and A7f2: the whole app with the real React in virtual time and with the REAL waits.
// The server holds a list of messages; every answer takes `slow` ms. Rows that are red are findings.
import * as React from "react";
import { AccountId } from "@yaarian/shared";

import { AppRoot } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/App";
import { callRuntimeFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/calls/callScope";
import { appOwnerFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { memoryStorage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { FRIENDSHIP, ME, makeMessage, makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { CHAT_GONE_TEXT, PROFILE_GONE_TEXT } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/goneTexts";
import { fakes, unfake, jsonResponse, no, sessionOf, KEY, INSTALL_ID, ORIGINS, PROFILE, FRIEND, Socket, said } from "./app";
import { mount } from "./mount";

const { AppState } = require("react-native") as typeof import("react-native");
let fronts: ((state: string) => void)[] = [];
beforeEach(() => {
  fakes();
  fronts = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (s: string) => void) => { fronts.push(heard); return { remove: () => void (fronts = fronts.filter((one) => one !== heard)) }; }) as never);
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
});
afterEach(() => { jest.useRealTimers(); unfake(); });

const settle = async () => { for (let n = 0; n < 4; n += 1) await new Promise((r) => setImmediate(r)); };
const step = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); await settle(); };
const person = (n: number, handle = `person_${n}`) => ({ accountId: AccountId.parse(`acct_${String(n).padStart(22, "P")}`), handle, interests: ["music"], languages: ["en"] });

type Answer = (query: URLSearchParams) => Response;
async function phone(slow = 50) {
  const w = { slow: () => slow, sent: [] as string[], at: [] as number[], answers: new Map<string, Answer>() };
  const good = (line: string, body: unknown) => void w.answers.set(line, () => jsonResponse(body));
  good("GET /v1/me/profile", PROFILE);
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"] });
  good("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
  good(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  good("GET /v1/account/status", { status: "active" });
  good("POST /v1/session/renew", { expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() });
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const [path, query = ""] = url.slice(ORIGINS.http.length).split("?");
    const line = `${init.method} ${path}`;
    w.sent.push(line); w.at.push(Date.now());
    const answer = w.answers.get(line)?.(new URLSearchParams(query)) ?? jsonResponse({ items: [] }); // held when asked
    return new Promise<Response>((resolve) => setTimeout(() => resolve(answer), w.slow()));
  }) as unknown as typeof fetch;
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const s = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  await step(200);
  const last = () => Socket.all.at(-1)!;
  const open = async () => { last().open = true; last().onopen?.(); await settle(); };
  const lose = async () => { last().open = false; last().closed = true; last().onclose?.(); await settle(); };
  const front = async () => { [...fronts].forEach((heard) => heard("active")); await settle(); };
  const press = async (label: string) => { s.tap(label); await step(slow + 10); };
  const card = async (name: string) => { s.hosts().find((h) => typeof h.props.onClick === "function" && s.words(h).slice(1).startsWith(name))!.props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} }); await step(slow + 10); };
  /** Milliseconds until `there`; the network lets a waiting socket open `connect` ms after it was made. */
  const until = async (there: () => boolean, connect: number | null, limit = 40_000) => {
    const from = Date.now(); const made = new Map<Socket, number>();
    while (Date.now() - from < limit) {
      if (there()) return Date.now() - from;
      await step(50);
      for (const one of Socket.all) {
        if (one.closed || one.open) continue;
        if (!made.has(one)) made.set(one, Date.now());
        if (connect !== null && Date.now() - made.get(one)! >= connect) { one.open = true; one.onopen?.(); await settle(); }
      }
    }
    return Infinity;
  };
  const count = (line: string, from = 0) => w.sent.slice(from).filter((one) => one === line).length;
  return { w, good, s, owner, open, lose, front, press, card, until, count, last };
}
type Phone = Awaited<ReturnType<typeof phone>>;
const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const news = (p: Phone) => p.good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND), makeMessage("new", "2026-12-24T00:01:00.000Z", FRIEND)] });
const rank = (list: number[], share: number) => [...list].sort((x, y) => x - y)[Math.min(list.length - 1, Math.floor(list.length * share))]!;

test("how long until a message of the gap is seen, 60 times each", async () => {
  const rows: string[] = [];
  for (const [name, act, connect] of [
    ["foreground, connection lost and possible again at once (Wi-Fi to mobile, server restart)", async (p: Phone) => { await p.lose(); }, 200],
    ["return, the connection still open", async (p: Phone) => { await p.front(); }, 200],
    ["return, the closing is noticed at the return", async (p: Phone) => { await p.lose(); await p.front(); }, 200],
    ["return, REST works and events never open", async (p: Phone) => { await p.lose(); await p.front(); }, null],
  ] as [string, (p: Phone) => Promise<void>, number | null][]) {
    const times: number[] = [];
    for (let n = 0; n < 60; n += 1) {
      Socket.all = [];
      const p = await phone();
      await p.open(); await step(10_000);
      await p.press("calm_fox");
      news(p);
      await act(p);
      times.push(await p.until(() => p.s.text().includes("hello new"), connect));
      p.s.render(null);
    }
    rows.push(`${name}: median ${rank(times, 0.5)}, 90% ${rank(times, 0.9)}, longest ${rank(times, 1)} ms`);
  }
  console.log(rows.join("\n"));
}, 200_000);

test("requests of one return, of one return with a reconnection, of a reconnection alone", async () => {
  const rows: string[] = [];
  for (const [name, act] of [
    ["return, connected", async (p: Phone) => { await p.front(); }],
    ["return and closing together", async (p: Phone) => { await p.lose(); await p.front(); }],
    ["reconnection alone", async (p: Phone) => { await p.lose(); }],
    ["return, away, return within 3 s", async (p: Phone) => { await p.front(); await step(1_500); await p.front(); await step(1_500); await p.front(); }],
  ] as [string, (p: Phone) => Promise<void>][]) {
    Socket.all = [];
    const p = await phone(); await p.open(); await step(10_000); await p.press("calm_fox");
    const from = p.w.sent.length; const at = Date.now();
    await act(p); await p.until(() => false, 200, 12_000);
    const by = new Map<string, number>(); p.w.sent.slice(from).forEach((line) => by.set(line, (by.get(line) ?? 0) + 1));
    rows.push(`${name}: ${JSON.stringify([...by])} first at ${p.w.at.slice(from).map((t) => t - at).join(",")}`);
    p.s.render(null);
  }
  console.log(rows.join("\n"));
}, 60_000);

test("a return after the phone slept, the elapsed clock standing still since just after the opening: it reads", async () => {
  const p = await phone(); await p.open(); await p.press("calm_fox"); await step(500);
  news(p); // while the phone sleeps for an hour; the dead connection is not noticed
  const still = performance.now();
  jest.setSystemTime(Date.now() + 3_600_000);
  jest.spyOn(performance, "now").mockImplementation(() => still);
  const from = p.w.sent.length;
  await p.front();
  await step(20_000);
  console.log("after a sleep:", p.count(HISTORY, from), "readings of the history; shown:", p.s.text().includes("hello new"));
  expect(p.s.text()).toContain("hello new");
  p.s.render(null);
});

/** Five pages of three people. */
const pages = (p: Phone) => p.w.answers.set("GET /v1/discovery", (query) => {
  const page = Number((query.get("cursor") ?? "c0").slice(1));
  return jsonResponse({ items: [0, 1, 2].map((n) => person(page * 3 + n)), nextCursor: page < 5 ? `c${page + 1}` : null });
});
const shown = (p: Phone) => [...new Set(p.s.text().match(/person_\d+(?=You both)/g) ?? [])].map((one) => Number(one.slice(7)));
async function searching(p: Phone, more: number) {
  pages(p); await p.press("Find friends"); await p.press("music"); await p.press("Browse");
  for (let n = 0; n < more; n += 1) await p.press("Show more");
}

test("page 4 of a search, a second away: what is on the screen", async () => {
  const p = await phone(); await p.open(); await step(10_000); await searching(p, 3);
  const before = shown(p);
  await p.front(); await step(1_000);
  const early = shown(p);
  await step(1_500);
  console.log(`before ${before.length}, one second after the return ${early.length}, 2.5 s after it ${shown(p).length}: ${shown(p)}`);
  await p.card("person_2"); expect(p.s.button("Report")).toBeDefined(); await p.press("Back");
  await p.press("Show more"); expect(shown(p)).toEqual(Array.from({ length: 15 }, (_, n) => n)); // D-533: left as it is
  p.s.render(null);
});

test("'Show more' on its way when the first page is read anew: nobody is left out", async () => {
  const p = await phone(); await p.open(); await step(10_000); await searching(p, 2);
  expect(shown(p)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  p.w.slow = () => 3_000; // the next page is slow
  p.s.tap("Show more"); await settle();
  p.w.slow = () => 50; // the reading is quick
  await p.lose(); await p.until(() => p.last().open, 100, 8_000);
  await step(4_000);
  const now = shown(p);
  console.log("on the screen:", now.join(","));
  expect(now).toEqual(Array.from({ length: now.length }, (_, n) => n)); // no gap
  p.s.render(null);
});

test("orders: 200 random orders of readings and pages, nothing old wins and no gap", async () => {
  let seed = 5; const roll = () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
  const old: string[] = []; const gap: string[] = []; const left: string[] = []; let taps = 0;
  for (let round = 0; round < 200; round += 1) {
    Socket.all = [];
    const p = await phone(); await p.open(); await step(3_000);
    // Person 1 is there or not; the state at the last question is the truth.
    let there = true;
    p.w.answers.set("GET /v1/discovery", (query) => { const page = Number((query.get("cursor") ?? "c0").slice(1)); return jsonResponse({ items: [0, 1, 2].filter((n) => page > 0 || n !== 1 || there).map((n) => person(page * 3 + n)), nextCursor: page < 4 ? `c${page + 1}` : null }); });
    await p.press("Find friends"); await p.press("music"); await p.press("Browse");
    p.w.slow = () => [30, 700, 3_000, 9_000][Math.floor(roll() * 4)]!;
    const story: string[] = [];
    for (let n = 0; n < 6; n += 1) {
      const pick = roll();
      if (pick < 0.3) { there = !there; story.push(there ? "comes" : "goes"); }
      else if (pick < 0.55 && p.s.button("Show more") !== undefined) { p.s.tap("Show more"); story.push("more"); }
      else if (pick < 0.8) { await p.lose(); await p.until(() => p.last().open, 50, 8_000); story.push("reconnect"); }
      else { await p.front(); story.push("return"); }
      await step([50, 1_000, 4_000][Math.floor(roll() * 3)]!);
    }
    await step(30_000);
    p.w.slow = () => 50; await step(10);
    const all = shown(p); const least = [0, ...(all.includes(1) ? [1] : []), 2];
    if (all.some((n, at) => at > 0 && n - all[at - 1]! > 2) || JSON.stringify(all.slice(0, least.length)) !== JSON.stringify(least)) gap.push(`${round}: ${all} after ${story.join(" > ")}`);
    await p.lose(); await p.until(() => p.last().open, 50, 60_000); await step(200);
    // D-533: only a list of one page is read again; a longer one is left, and a tap on somebody who is gone says so.
    if (gap.length + old.length + left.length < 6) console.log('round', round, String(all), story.join(' > '));
    if (shown(p).includes(1) !== there) (shown(p).length <= 3 ? old : left).push(`${round}: ${story.join(" > ")}`);
    if (shown(p).includes(1) && !there) {
      p.w.answers.set("GET /v1/profiles/" + person(1).accountId, () => no(404, "not_found")); await p.card("person_1"); await step(100); taps += 1;
      if (!p.s.text().includes(PROFILE_GONE_TEXT) || shown(p).includes(1)) old.push(`${round}: tap on a card of somebody who is gone`);
    }
    if (p.s.errors.length > 0) old.push(`${round} threw ${String(p.s.errors[0])}`);
    p.s.render(null);
  }
  console.log(`longer lists left alone and not up to date ${left.length}, taps on somebody who is gone ${taps}; old ${old.length}\n${old.slice(0, 5).join("\n")}\ngaps ${gap.length}\n${gap.slice(0, 5).join("\n")}`);
  expect(old).toEqual([]); expect(gap).toEqual([]);
}, 200_000);

test("requests list, friends list, chat, profile: an old answer that comes last changes nothing", async () => {
  const p = await phone(); await p.open(); await step(10_000);
  const twice = async (line: string, older: () => Response, newer: () => Response) => {
    p.w.slow = () => 9_000; p.w.answers.set(line, older); await p.lose(); await p.until(() => p.last().open, 50, 8_000); await step(100);
    p.w.slow = () => 50; p.w.answers.set(line, newer); await p.lose(); await p.until(() => p.last().open, 50, 8_000); await step(12_000);
  };
  const FRIENDS = "GET /v1/friendships"; const him = { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] };
  await twice(FRIENDS, () => jsonResponse({ items: [] }), () => jsonResponse(him)); expect(p.s.text()).toContain("calm_fox");
  await p.press("calm_fox");
  await twice(HISTORY, () => no(404, "not_found"), () => jsonResponse({ items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] })); expect(p.s.text()).toContain("hello abc");
  await p.press("Back"); await p.press("Requests");
  const REQUESTS = "GET /v1/friend-requests"; const one = makeRequest({ expiresAt: new Date(Date.now() + 9 * 86_400_000).toISOString() });
  await twice(REQUESTS, () => jsonResponse({ items: [one] }), () => jsonResponse({ items: [] })); expect(p.s.text()).toContain("No requests waiting.");
  p.good("GET /v1/discovery", { items: [{ ...person(1), accountId: FRIEND, handle: "calm_fox" }], nextCursor: null });
  await p.press("Find friends"); await p.press("music"); await p.press("Browse"); await p.card("calm_fox");
  await twice(`GET /v1/profiles/${FRIEND}`, () => no(404, "not_found"), () => jsonResponse({ ...person(1), accountId: FRIEND, handle: "calm_fox" }));
  expect(p.s.button("Report")).toBeDefined(); expect(p.s.text()).not.toContain(PROFILE_GONE_TEXT);
  expect(p.s.errors).toEqual([]);
  p.s.render(null);
}, 60_000);

test("a suspended person: closed by the server with a slow or lost first answer, how long until told", async () => {
  const times: number[] = [];
  for (let n = 0; n < 40; n += 1) {
    Socket.all = [];
    const p = await phone(); await p.open(); await step(5_000);
    // The first question, at the closing, is lost; the next is that of the rule. Everything else is not asked for.
    let asked = 0;
    p.w.answers.set("GET /v1/account/status", () => ((asked += 1) === 1 ? no(503, "internal") : jsonResponse({ status: "suspended", until: null, reason: "spam" })));
    await p.lose();
    const from = Date.now();
    while (p.owner.auth.getView().barred === null && Date.now() - from < 500_000) { await step(500); if (!p.last().closed) await p.lose(); }
    times.push(Date.now() - from); p.s.render(null);
  }
  console.log(`told after: median ${rank(times, 0.5)}, longest ${rank(times, 1)} ms`);
  expect(rank(times, 1)).toBeLessThan(420_000);
}, 100_000);

test("289: a chat and a profile that close beneath a call are said once when seen, on iOS; another call after it says nothing again", async () => {
  const p = await phone(); await p.open(); await step(10_000); await p.press("calm_fox");
  const calls = callRuntimeFor(p.owner.scopes.current()!, { selfId: ME, environment: "test" })!;
  expect(calls).toBeDefined();
  p.good("GET /v1/friendships", { items: [] }); p.w.answers.set(HISTORY, () => no(404, "not_found"));
  said.length = 0; await p.front(); await step(3_000);
  expect(said.filter((one) => one === CHAT_GONE_TEXT)).toHaveLength(1);
  await p.front(); await step(3_000); await p.press("Settings"); await p.press("Friends");
  expect(said.filter((one) => one === CHAT_GONE_TEXT)).toHaveLength(1);
  p.s.render(null);
});
