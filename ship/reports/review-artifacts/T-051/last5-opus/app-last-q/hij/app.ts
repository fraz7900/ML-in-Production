// Review only, T-052 E9: the real AppRoot with React's own effects, over a small model of the server's half (deletion.ts, e4-brief.md).
import * as React from "react";
import { AccessibilityInfo, AppState, BackHandler, Platform } from "react-native";

import { AppRoot } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/App";
import { callRuntimeFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/calls/callScope";
import { appOwnerFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { memoryStorage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { callEvent } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { mount, turn, type Host } from "./mount";
import { FRIEND, FRIENDSHIP, INSTALL_ID, KEY, ME, ORIGINS, deferred, incoming, jsonResponse, ringing, sessionOf, world } from "./world";

export { FRIEND, INSTALL_ID, KEY, ORIGINS, deferred, jsonResponse, sessionOf, turn, callEvent };
export const ERASE_BY = "2027-01-24T10:00:00.000Z";
export const PROFILE = { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] };
export const no = (status: number, error: string) => jsonResponse({ error }, status);
export const ok = () => jsonResponse({ eraseBy: ERASE_BY });
export const DEL = "DELETE /v1/account";
export type Screen = ReturnType<typeof mount>;

export class Socket {
  static all: Socket[] = [];
  onopen: (() => void) | null = null; onmessage: ((m: { data: unknown }) => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null;
  protocol = "yaarian.v1"; open = false; closed = false; token: string;
  constructor(_url: string, protocols: string[]) { this.token = protocols[1]!; Socket.all.push(this); }
  close() { this.closed = true; }
}
export const said: string[] = [];
export let back: (() => boolean)[] = [];
const fronts = new Set<(state: string) => void>();
let realSocket: unknown;
export function fakes(os: "ios" | "android" = "ios") {
  realSocket = (globalThis as any).WebSocket;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  Socket.all = []; said.length = 0; back = []; fronts.clear();
  jest.replaceProperty(Platform, "OS", os);
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (s: string) => void) => { fronts.add(heard); return { remove: () => void fronts.delete(heard) }; }) as never);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, heard: () => boolean) => { back.push(heard); return { remove: () => void (back = back.filter((one) => one !== heard)) }; }) as never);
}
export function unfake() { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; }

export async function app({ signedIn = true, storage = undefined as ReturnType<typeof memoryStorage> | undefined } = {}) {
  const w = await world();
  const sent: { line: string; token: string | null; body: unknown; signal: AbortSignal | undefined }[] = [];
  const answers = new Map<string, () => Response | Promise<Response>>();
  /** `dead`: sign-ins that are over. `deleted`: those that a deletion ended and that get the same 200 again. */
  const server = { dead: new Set<string>(), deleted: new Set<string>(), barred: null as null | { status: string; until?: string | null; reason: string } };
  const good = (line: string, body: unknown) => void answers.set(line, () => jsonResponse(body));
  good("GET /v1/me/profile", PROFILE);
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"], introPrompts: [] });
  good("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
  good("GET /v1/friend-requests", { items: [] });
  good("POST /v1/session/renew", { expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() });
  answers.set("GET /v1/account/status", () => jsonResponse(server.barred ?? { status: "active" }));
  answers.set("DELETE /v1/session", () => new Response(null, { status: 204 }));
  answers.set("POST /v1/accounts", () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201));
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length)}`;
    const token = new Headers(init.headers).get("authorization")?.replace("Bearer ", "") ?? null;
    sent.push({ line, token, body: init.body, signal: init.signal ?? undefined });
    if (token !== null && line !== DEL && server.dead.has(token)) return no(401, "unauthorized");
    if (server.barred !== null && token !== null && ![DEL, "GET /v1/account/status", "POST /v1/session/renew", "DELETE /v1/session"].includes(line)) return no(403, "suspended");
    return answers.get(line)?.() ?? jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const disk = storage ?? memoryStorage({ "yaarian.installId": INSTALL_ID, ...(signedIn ? { [KEY]: JSON.stringify(sessionOf("A")) } : {}) });
  const store = new SessionStore(disk, () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const element = React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  const start = async () => { const made = mount(element); await turn(); await turn(); return made; };
  const online = async () => { const last = Socket.all.at(-1)!; last.open = true; last.onopen?.(); await turn(); await turn(); };
  /** The server's side of a deletion: every sign-in ends, and it closes the open sockets. */
  const die = (token: string) => { server.dead.add(token); server.deleted.add(token); Socket.all.filter((s) => s.token === token && s.open && !s.closed).forEach((s) => { s.open = false; s.onclose?.(); }); };
  answers.set(DEL, () => { const token = sent.at(-1)!.token!; if (server.dead.has(token) && !server.deleted.has(token)) return no(401, "unauthorized"); die(token); return ok(); });
  const count = (line: string, from = 0) => sent.slice(from).filter((one) => one.line === line).length;
  const lines = (from = 0) => sent.slice(from).map(({ line }) => line);
  const front = async () => { [...fronts].forEach((heard) => heard("active")); await turn(); await turn(); };
  const calls = () => callRuntimeFor(owner.scopes.current()!, { selfId: ME, environment: "test" })!;
  const ring = async () => {
    const call = incoming(w.clock);
    const live = { ...call, ringExpiresAt: new Date(Date.now() + 50_000).toISOString() };
    good(`GET /v1/calls/${call.id}`, live);
    owner.scopes.current()!.bus.publish(ringing(live as never));
    await turn();
    return live;
  };
  const giveUp = async (live: { id: string }) => {
    good(`GET /v1/calls/${live.id}`, { ...live, state: "cancelled" });
    owner.scopes.current()!.bus.publish(callEvent("call.cancelled", live.id as never)); await turn(); await turn();
  };
  return { w, server, sent, answers, good, disk, store, owner, auth: owner.auth, element, start, online, die, count, lines, front, calls, ring, giveUp };
}
export type App = Awaited<ReturnType<typeof app>>;
export const press = async (screen: Screen, label: string) => { screen.tap(label); await turn(); await turn(); };
export const pressBack = async () => { const taken = back.length > 0 && back.at(-1)!(); await turn(); return taken; };
export const pass = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** What a screen reader or a finger reaches. */
export function reach(screen: Screen, os: "ios" | "android" = "ios") {
  const buttons: string[] = []; const lives: string[] = [];
  const walk = (host: Host | string, hidden: boolean): void => {
    if (typeof host === "string") return;
    const { props } = host;
    const styles = [props.style].flat(9).filter(Boolean) as { display?: string }[];
    const mine = os === "ios" ? props.accessibilityElementsHidden === true : props.importantForAccessibility === "no-hide-descendants";
    const now = hidden || mine || styles.some(({ display }) => display === "none");
    if (!now && typeof (props.onClick ?? props.onPress) === "function") buttons.push(screen.words(host).trim() + (props.accessibilityState?.disabled ? " (off)" : ""));
    if (!now && (props.accessibilityLiveRegion === "polite" || props["aria-live"] === "polite")) lives.push(screen.words(host));
    host.children.forEach((child) => walk(child, now));
  };
  screen.hosts()[0]!.children.forEach((child) => walk(child, false));
  return { buttons, lives };
}
export const toDelete = async (screen: Screen, barred = false) => {
  if (!barred) await press(screen, "Settings");
  await press(screen, "Delete my account"); await pass(520);
};

