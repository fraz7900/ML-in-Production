import { ApiClient } from "../src/api/client";
import { AuthController, type SessionApi } from "../src/session/authController";
import { SessionStore, type StoredSession } from "../src/session/sessionStore";
import { ScopeOwner } from "../src/sync/sessionScope";
import { INSTALL_ID, jsonResponse } from "./fixtures";
import { memoryStorage, sessionOf, type MemoryStorage } from "./storageFakes";

export const DAY = 24 * 60 * 60 * 1000;
export const HOUR = 60 * 60 * 1000;
export const KEY = "yaarian.session";
export const BASE = Date.parse("2026-12-22T12:00:00.000Z");
export const iso = (ms: number): string => new Date(ms).toISOString();

/** Fires every due timer in order, including the ones a fired timer adds. */
export class Clock {
  constructor(public nowMs = BASE, public monotonicMs = 0) {}
  private id = 0;
  private timers = new Map<number, { at: number; run: () => void }>();
  now = (): Date => new Date(this.nowMs);
  schedule = (run: () => void, delayMs: number): (() => void) => {
    const id = (this.id += 1);
    this.timers.set(id, { at: this.nowMs + delayMs, run });
    return () => void this.timers.delete(id);
  };
  advance(ms: number): void {
    this.nowMs += ms;
    this.monotonicMs += ms;
    for (const [id, timer] of [...this.timers].sort((a, b) => a[1].at - b[1].at)) {
      if (timer.at > this.nowMs || !this.timers.has(id)) continue;
      this.timers.delete(id);
      timer.run();
    }
  }
}

export interface Sent { method: string; url: string; init: RequestInit }
/** The app's own wiring (App.tsx) with the real client, store and scope; only fetch, storage and the clock are fake. */
export function app(options: { seed?: StoredSession; storage?: MemoryStorage; clock?: Clock; reply?: (sent: Sent) => Promise<Response> } = {}) {
  const clock = options.clock ?? new Clock();
  const storage = options.storage ?? memoryStorage({ "yaarian.installId": INSTALL_ID, ...(options.seed === undefined ? {} : { [KEY]: JSON.stringify(options.seed) }) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const sent: Sent[] = [];
  const reply = options.reply ?? (async (request: Sent) => (request.method === "DELETE" ? new Response(null, { status: 204 }) : jsonResponse({ expiresAt: iso(clock.nowMs + 365 * DAY) }, 200)));
  const fetchImpl = ((url: string, init: RequestInit) => {
    const request = { method: init.method ?? "GET", url, init };
    sent.push(request);
    return reply(request);
  }) as unknown as typeof fetch;
  let controller: AuthController | null = null;
  const rejected = (token: string) => void controller?.sessionRejected(token);
  const client = new ApiClient({
    baseUrl: "https://api.example.test",
    getToken: () => controller?.token() ?? null,
    onUnauthorized: rejected,
    onForeignUnauthorized: (token) => controller?.checkSignIn(token),
    fetchImpl,
  });
  const owner = new ScopeOwner(client, rejected, clock.schedule);
  const ownCalls = { onUnauthorized: () => undefined, onForeignUnauthorized: () => undefined };
  const api: SessionApi = {
    renewSession: (token, signal) => client.forSession(token, ownCalls).renewSession(signal),
    deleteSession: (token, signal) => client.forSession(token, ownCalls).deleteSession(signal),
  };
  // Registration does not go through `fetch` here, so it is counted where it is called (521).
  let registrations = 0;
  const register = async () => {
    registrations += 1;
    return { ...sessionOf("B"), ageAssurance: "declared" } as never;
  };
  const auth = new AuthController(store, register, clock.now, owner, {
    api,
    schedule: clock.schedule,
    monotonicNow: () => clock.monotonicMs,
    chance: () => 0, // the waits are exact here; their spread has its own tests (F-T-048-442)
  });
  controller = auth;
  return { clock, storage, store, sent, client, owner, auth, registrations: () => registrations, renewals: () => sent.filter((r) => r.url.endsWith("/v1/session/renew")).length, deletes: () => sent.filter((r) => r.method === "DELETE").length };
}
/** A fetch that never answers but honours its abort signal. */
export const hangs = ({ init }: Sent): Promise<Response> =>
  new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
