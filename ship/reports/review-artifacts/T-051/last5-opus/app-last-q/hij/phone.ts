// Review only (T-048 A7g): one phone with the whole app and the real React, against a model of our server. Virtual time.
// Differences to watch.test.ts: a connection can be cut after a chosen time, be half dead, and every question's cause is kept.
import * as React from "react";

import { AppRoot } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/App";
import { appOwnerFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { memoryStorage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { FRIENDSHIP } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { fakes, unfake, jsonResponse, no, sessionOf, KEY, INSTALL_ID, ORIGINS, PROFILE, FRIEND, Socket } from "./app";
import { mount } from "./mount";

const { AppState } = require("react-native") as typeof import("react-native");
export const MIN = 60_000;
export const DAY = 86_400_000;
export const STATUS = "GET /v1/account/status";
export const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);

let fronts: ((state: string) => void)[] = [];
export function begin() {
  fakes();
  fronts = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (s: string) => void) => { fronts.push(heard); return { remove: () => void (fronts = fronts.filter((one) => one !== heard)) }; }) as never);
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
}
export function end() { jest.useRealTimers(); unfake(); }
export const settle = async (n = 4) => { for (let k = 0; k < n; k += 1) await new Promise((r) => setImmediate(r)); };
export const step = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); await settle(); };

export interface Server {
  suspended: boolean; net: "up" | "down"; events: "up" | "refused"; lose: number; slow: () => number; renewWord: "good" | "lost" | "refused";
  /** A connection lives this long, then it is cut (Infinity: stands). */
  lives: () => number;
  /** Closings of the server do not reach the phone; `hear` tells them. */
  halfDead: boolean;
}
export interface Asked { at: number; suspended: boolean; done: number | null; others: number; barred: boolean }

export async function phone(roll: () => number, { renewDue = false, quiet = false } = {}) {
  const w: Server = { suspended: false, net: "up", events: "up", lose: 0, slow: () => 50, renewWord: "good", lives: () => Infinity, halfDead: false };
  const asked: Asked[] = [];
  const all: { at: number; line: string }[] = [];
  let out = 0;
  let barredNow = () => false;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length)}`;
    all.push({ at: Date.now(), line });
    const status = line === STATUS;
    const mine: Asked = { at: Date.now(), suspended: w.suspended, done: null, others: out, barred: barredNow() };
    if (status) { asked.push(mine); out += 1; }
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
  barredNow = () => owner.auth.getView().barred !== null;
  const mine = Socket.all.length;
  const s = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  await (quiet ? settle(2) : step(200));

  const cutAt = new Map<Socket, number>();
  const dead = new Set<Socket>(); // the server has closed it, the phone has not heard
  const openings: number[] = [];
  const tries: number[] = [];
  const close = (socket: Socket) => { socket.open = false; socket.closed = true; socket.onclose?.(); };
  /** The network's side of the sockets: called at each step. */
  const sockets = () => {
    for (const socket of Socket.all.slice(mine)) {
      if (socket.closed) continue;
      const may = w.net === "up" && !w.suspended && w.events === "up";
      if (!cutAt.has(socket)) {
        cutAt.set(socket, Infinity);
        tries.push(Date.now());
        if (!may) { close(socket); continue; }
        const lives = w.lives();
        cutAt.set(socket, Date.now() + lives);
        socket.open = true; openings.push(Date.now()); socket.onopen?.();
        if (lives === 0) close(socket);
      } else if (socket.open && (!may || Date.now() >= cutAt.get(socket)!)) {
        if (w.halfDead) dead.add(socket); else close(socket);
      }
      if (dead.has(socket) && !w.halfDead && !socket.closed) close(socket);
    }
  };
  const run = async (ms: number, each: (now: number) => void = () => undefined, by = 500) => { for (let gone = 0; gone < ms; gone += by) { await step(by); sockets(); await settle(); each(Date.now()); } };
  const front = async () => { [...fronts].forEach((heard) => heard("active")); await settle(); };
  const sleep = async (ms: number, back = true) => { jest.setSystemTime(Date.now() + ms); if (back) await front(); };
  /** A connection that really works. */
  const online = () => Socket.all.slice(mine).some((one) => one.open && !one.closed && !dead.has(one));
  return { w, s, owner, asked, all, run, front, sleep, sockets, barred: barredNow, online, openings, tries, close, mySockets: () => Socket.all.slice(mine) };
}
export type Phone = Awaited<ReturnType<typeof phone>>;
export const buckets = (times: number[], from: number, by = 1000) => { const n: Record<number, number> = {}; for (const at of times) if (at >= from) { const k = Math.floor((at - from) / by); n[k] = (n[k] ?? 0) + 1; } return n; };
