// Review only, question 3: the one rule for the check, on the whole app with the real React and a model of the server.
// An answer holds what was true when the server handled the question; it can be slow or lost. Virtual time.
import * as React from "react";

import { AppRoot } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/App";
import { appOwnerFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { memoryStorage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { fakes, unfake, jsonResponse, no, sessionOf, KEY, INSTALL_ID, ORIGINS, PROFILE, FRIEND, Socket } from "./app";
import { FRIENDSHIP } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { mount } from "./mount";

const { AppState } = require("react-native") as typeof import("react-native");
const MIN = 60_000;
const DAY = 86_400_000;
const STATUS = "GET /v1/account/status";
const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);

let fronts: ((state: string) => void)[] = [];
beforeEach(() => {
  fakes();
  fronts = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (s: string) => void) => { fronts.push(heard); return { remove: () => void (fronts = fronts.filter((one) => one !== heard)) }; }) as never);
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
});
afterEach(() => { jest.useRealTimers(); unfake(); });

const settle = async () => { for (let n = 0; n < 4; n += 1) { await new Promise((r) => setImmediate(r)); } };
const step = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); await settle(); };

interface World {
  /** What the server holds. */
  suspended: boolean; net: "up" | "down"; events: "up" | "refused" | "flapping"; lose: number; slow: () => number; renewWord: "good" | "lost" | "refused";
}
async function start(roll: () => number, renewDue = false) {
  const w: World = { suspended: false, net: "up", events: "up", lose: 0, slow: () => 50, renewWord: "good" };
  const asked: { at: number; suspended: boolean; done: number | null }[] = [];
  const all: string[] = [];
  let out = 0; let most = 0;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length)}`;
    all.push(line);
    const status = line === STATUS;
    const mine = { at: Date.now(), suspended: w.suspended, done: null as number | null };
    if (status) { asked.push(mine); out += 1; most = Math.max(most, out); }
    const lost = w.net === "down" || roll() < w.lose;
    const answer = (): Response => {
      if (status) return jsonResponse(mine.suspended ? { status: "suspended", until: null, reason: "rules" } : { status: "active" });
      if (line === "POST /v1/session/renew") return w.renewWord === "refused" ? no(503, "internal") : jsonResponse({ expiresAt: new Date(Date.now() + 365 * DAY).toISOString() });
      if (mine.suspended) return no(403, "suspended");
      if (line === "GET /v1/me/profile") return jsonResponse(PROFILE);
      if (line === "GET /v1/catalog") return jsonResponse({ interests: ["music"], languages: ["en"] });
      if (line === "GET /v1/friendships") return jsonResponse({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
      return jsonResponse({ items: [] });
    };
    try {
      return await new Promise<Response>((good, bad) => {
        init.signal?.addEventListener("abort", () => bad(new Error("aborted")));
        if (lost || (line === "POST /v1/session/renew" && w.renewWord === "lost")) { if (roll() < 0.5) setTimeout(() => bad(new Error("offline")), 20); return; }
        setTimeout(() => good(answer()), w.slow());
      });
    } finally { if (status) { out -= 1; mine.done = Date.now(); } }
  }) as unknown as typeof fetch;
  const expiresAt = new Date(Date.now() + (renewDue ? 100 : 365) * DAY).toISOString();
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt }) }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const s = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  await step(200);
  /** The network's side of the sockets: called often. */
  const seen = new Set<Socket>();
  const sockets = () => {
    for (const socket of Socket.all) {
      if (socket.closed) continue;
      const may = w.net === "up" && !w.suspended;
      if (!seen.has(socket)) {
        seen.add(socket);
        if (may && w.events !== "refused") { socket.open = true; socket.onopen?.(); if (w.events === "flapping") { socket.open = false; socket.closed = true; socket.onclose?.(); } }
        else { socket.closed = true; socket.onclose?.(); }
      } else if (socket.open && (!may || w.events !== "up")) { socket.open = false; socket.closed = true; socket.onclose?.(); }
    }
  };
  const run = async (ms: number, each: (now: number) => void = () => undefined) => { for (let gone = 0; gone < ms; gone += 500) { await step(500); sockets(); await settle(); each(Date.now()); } };
  const front = async () => { [...fronts].forEach((heard) => heard("active")); await settle(); };
  const sleep = async (ms: number, back = true) => { jest.setSystemTime(Date.now() + ms); if (back) await front(); };
  const barred = () => owner.auth.getView().barred !== null;
  return { w, s, owner, asked, all, run, front, sleep, barred, most: () => most, forget: () => { most = out; } };
}

test("one hour of refused connections: how many questions, and never two at once", async () => {
  const rows: string[] = [];
  for (const [name, set] of [
    ["events refused, person active", (w: World) => { w.events = "refused"; }],
    ["no network", (w: World) => { w.net = "down"; }],
    ["events refused, every answer after 9.9 s", (w: World) => { w.events = "refused"; w.slow = () => 9_900; }],
    ["events refused, every answer after 11 s", (w: World) => { w.events = "refused"; w.slow = () => 11_000; }],
    ["events refused, renewals refused and due", (w: World) => { w.events = "refused"; w.renewWord = "refused"; }],
    ["events accepted and closed at once", (w: World) => { w.events = "flapping"; }],
  ] as [string, (w: World) => void][]) {
    Socket.all = [];
    const t = await start(dice(name.length * 97), name.includes("renewals"));
    await t.run(5_000);
    const from = t.asked.length; const lines = t.all.length;
    t.forget();
    set(t.w);
    await t.run(60 * MIN);
    const times = t.asked.slice(from).map(({ at }) => at);
    const gaps = times.slice(1).map((at, n) => at - times[n]!);
    rows.push(`${name}: ${times.length} status, ${t.all.length - lines} requests, at most ${t.most()} at once, least gap ${Math.min(...gaps) / 1000} s, barred ${t.barred()}`);
    t.s.render(null);
  }
  console.log(rows.join("\n"));
}, 100_000);

test("random orders: a suspended person learns, an active one is never kept out", async () => {
  const late: string[] = []; const wrong: string[] = []; const twice = new Map<number, number>();
  let worst = 0; let learned = 0; let hours = 0; let questions = 0; let busiest = 0;
  const rounds = Number(process.env.ROUNDS ?? 25); const first = Number(process.env.FIRST ?? 1);
  for (let seed = first; seed < first + rounds; seed += 1) {
    const roll = dice(seed * 7307 + 11);
    Socket.all = [];
    const t = await start(roll, roll() < 0.4);
    const story: string[] = [];
    let awakeSince = 0; // awake time since the person is suspended and the network has been up without loss
    const watch = () => {
      if (t.w.suspended && t.w.net === "up" && t.w.lose === 0 && !t.barred()) { awakeSince += 500; worst = Math.max(worst, awakeSince); if (awakeSince > 7 * MIN + 11_000 + 7_000) { late.push(`seed ${seed}: ${story.slice(-9).join(" > ")}`); awakeSince = Number.NEGATIVE_INFINITY; } }
      else { if (t.barred() && awakeSince > 0) learned += 1; awakeSince = 0; }
    };
    const before = t.asked.length;
    for (let n = 0; n < 14; n += 1) {
      const pick = roll();
      if (pick < 0.16) { t.w.suspended = true; story.push("suspended"); }
      else if (pick < 0.30) { t.w.suspended = false; story.push("lifted"); }
      else if (pick < 0.40) { t.w.net = t.w.net === "up" ? "down" : "up"; story.push(`net ${t.w.net}`); }
      else if (pick < 0.52) { t.w.events = (["up", "refused", "up", "flapping"] as const)[Math.floor(roll() * 4)]!; story.push(`events ${t.w.events}`); }
      else if (pick < 0.62) { const least = [50, 3_000, 9_000, 12_000][Math.floor(roll() * 4)]!; t.w.slow = () => least * (0.5 + roll()); story.push(`slow ${least}`); }
      else if (pick < 0.68) { t.w.lose = t.w.lose === 0 ? 0.5 : 0; story.push(`lose ${t.w.lose}`); }
      else if (pick < 0.76) { t.w.renewWord = (["good", "lost", "refused"] as const)[Math.floor(roll() * 3)]!; story.push(`renew ${t.w.renewWord}`); }
      else if (pick < 0.86) { const ms = [5_000, 50_000, 10 * MIN, 9 * 60 * MIN][Math.floor(roll() * 4)]!; story.push(`sleep ${ms / 1000} s`); await t.sleep(ms, roll() < 0.8); }
      else if (pick < 0.94) { story.push("return"); await t.front(); }
      else if (t.barred()) { story.push("check again"); void t.owner.auth.checkAccount(); }
      await t.run([2_000, 15_000, 60_000, 4 * MIN][Math.floor(roll() * 4)]!, watch);
    }
    // At rest: a good network, quick answers. Then a return, and what is shown must be what the server holds.
    t.w.net = "up"; t.w.lose = 0; t.w.slow = () => 50; t.w.events = "up"; story.push("at rest");
    await t.run(8 * MIN, watch);
    if (!t.barred() && t.w.suspended) wrong.push(`seed ${seed}: suspended and not told: ${story.slice(-9).join(" > ")}`);
    await t.sleep(61_000); await t.run(12_000);
    if (t.barred() !== t.w.suspended) wrong.push(`seed ${seed}: shows ${t.barred()}, is ${t.w.suspended}: ${story.slice(-9).join(" > ")}`);
    twice.set(t.most(), (twice.get(t.most()) ?? 0) + 1);
    questions += t.asked.length - before; hours += 1;
    for (const { at } of t.asked) busiest = Math.max(busiest, t.asked.filter((one) => one.at >= at && one.at < at + 60 * MIN).length);
    if (t.s.errors.length > 0) wrong.push(`seed ${seed}: threw ${String(t.s.errors[0])}`);
    t.s.render(null);
  }
  console.log(`rounds ${rounds}; learned ${learned}; longest awake wait ${worst / 1000} s; questions ${questions}; busiest hour ${busiest}; at once: ${JSON.stringify([...twice])}\nlate:\n${late.join("\n")}\nwrong:\n${wrong.join("\n")}`);
  expect(wrong).toEqual([]);
  expect(late).toEqual([]);
}, 110_000);
