// Review only: phone.ts again, but the network's side runs on the elapsed clock, so that the phone's date can be set
// back or forward without moving the network. The app is the whole app, drawn by the real React.
import * as React from "react";

import { AppRoot } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/App";
import { appOwnerFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { memoryStorage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { FRIENDSHIP, makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { fakes, unfake, jsonResponse, no, sessionOf, KEY, INSTALL_ID, ORIGINS, PROFILE, FRIEND, Socket } from "./app";
import { mount } from "./mount";

const { AppState } = require("react-native") as typeof import("react-native");
export const MIN = 60_000;
export const STATUS = "GET /v1/account/status";
export const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
export const FRIENDS = "GET /v1/friendships";
export const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
export const el = () => performance.now();

let fronts: ((state: string) => void)[] = [];
export function begin() {
  fakes(); fronts = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (s: string) => void) => { fronts.push(heard); return { remove: () => void (fronts = fronts.filter((one) => one !== heard)) }; }) as never);
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
}
export function end() { jest.useRealTimers(); unfake(); }
export const settle = async (n = 4) => { for (let k = 0; k < n; k += 1) await new Promise((r) => setImmediate(r)); };
export const step = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); await settle(); };

export interface Asked { at: number; suspended: boolean; done: number | null; others: number; barred: boolean; lost: boolean }
export async function phone2(roll: () => number) {
  const w = { suspended: false, net: "up", events: "up", lose: 0, slow: () => 50, lives: () => Infinity as number, tooOld: false, wait: new Map<string, number>(), special: new Map<string, () => Response>([["POST /v1/reports", () => new Response(null, { status: 204 })], ["POST /v1/blocks", () => new Response(null, { status: 204 })]]), messages: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] };
  const bodies: { line: string; body: any }[] = [];
  const asked: Asked[] = []; const all: { at: number; line: string; denied: boolean }[] = []; let out = 0; let barredNow = () => false;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length).split("?")[0]}`;
    all.push({ at: el(), line, denied: w.suspended && line !== STATUS && line !== "POST /v1/session/renew" });
    const status = line === STATUS; const lost = w.net === "down" || roll() < w.lose;
    const mine: Asked = { at: el(), suspended: w.suspended, done: null, others: out, barred: barredNow(), lost };
    if (status) { asked.push(mine); out += 1; }
    if (init.body !== undefined && init.body !== null) bodies.push({ line, body: JSON.parse(init.body as string) });
    const special = w.special.get(line);
    const answer = (): Response => {
      if (special !== undefined && !(mine.suspended && !status)) return special();
      if (w.tooOld && !status) return no(403, "client_too_old");
      if (status) return jsonResponse(mine.suspended ? { status: "suspended", until: null, reason: "rules" } : { status: "active" });
      if (line === "POST /v1/session/renew") return jsonResponse({ expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() });
      if (mine.suspended) return no(403, "suspended");
      if (line === "GET /v1/me/profile") return jsonResponse(PROFILE);
      if (line === "GET /v1/catalog") return jsonResponse({ interests: ["music"], languages: ["en"] });
      if (line === FRIENDS) return jsonResponse({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
      if (line === HISTORY) return jsonResponse({ items: w.messages });
      return jsonResponse({ items: [] });
    };
    try {
      return await new Promise<Response>((good, bad) => {
        init.signal?.addEventListener("abort", () => bad(new Error("aborted")));
        if (lost) { if (roll() < 0.5) setTimeout(() => bad(new Error("offline")), 20); return; }
        const ready = answer(); setTimeout(() => good(ready), w.wait.get(line) ?? w.slow());
      });
    } finally { if (status) { out -= 1; mine.done = el(); } }
  }) as unknown as typeof fetch;
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() }) }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  barredNow = () => owner.auth.getView().barred !== null;
  const mine = Socket.all.length;
  const s = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  await step(200);
  const cutAt = new Map<Socket, number>(); const openings: number[] = []; const tries: number[] = [];
  const close = (socket: Socket) => { socket.open = false; socket.closed = true; socket.onclose?.(); };
  const sockets = () => {
    for (const socket of Socket.all.slice(mine)) {
      if (socket.closed) continue;
      const may = w.net === "up" && !w.suspended && w.events === "up";
      if (!cutAt.has(socket)) {
        tries.push(el()); cutAt.set(socket, Infinity);
        if (!may) { close(socket); continue; }
        const lives = w.lives(); cutAt.set(socket, el() + lives);
        socket.open = true; openings.push(el()); socket.onopen?.();
        if (lives === 0) close(socket);
      } else if (socket.open && (!may || el() >= cutAt.get(socket)!)) close(socket);
    }
  };
  const run = async (ms: number, each: () => void = () => undefined, by = 500) => { for (let gone = 0; gone < ms; gone += by) { await step(by); sockets(); await settle(); each(); } };
  const front = async () => { [...fronts].forEach((heard) => heard("active")); await settle(); };
  /** The date alone moves: a phone that sleeps with its timers standing still, or a clock that is set. */
  const date = (ms: number) => jest.setSystemTime(Date.now() + ms);
  const online = () => Socket.all.slice(mine).some((one) => one.open && !one.closed);
  const cut = () => Socket.all.slice(mine).forEach((one) => { if (one.open && !one.closed) close(one); });
  const press = async (label: string) => { s.tap(label); await step(60); };
  const count = (line: string, from = 0) => all.slice(from).filter((one) => one.line === line).length;
  return { bodies, w, s, owner, asked, all, run, front, date, sockets, barred: barredNow, online, openings, tries, cut, press, count };
}
