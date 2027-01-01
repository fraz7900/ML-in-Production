/** A small server, the event socket, the phone's store and its front and back, for the app's root. No network. */
import { mount } from "./mount"; // first: it settles which React the rest gets
import * as React from "react";
import { AppState } from "react-native";

import { AppRoot } from "../../App";
import { appOwnerFor } from "../../src/session/appOwner";
import { SessionStore } from "../../src/session/sessionStore";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage, makeRequest } from "../fixtures";
import { accountFor, memoryStorage, sessionOf } from "../storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
export const GOOD_CODE = "ABCDEFGHJKMNPQRS"; // pragma: allowlist secret
export const USED_CODE = "ZZZZZZZZZZZZZZZZ"; // pragma: allowlist secret
export const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";

const card = (accountId: string, handle: string) => ({ accountId, handle, interests: ["music"], languages: ["en"] });
const no = (status: number, error: string) => jsonResponse({ error }, status);
const empty = () => new Response(null, { status: 204 });
const in30Days = () => new Date(Date.now() + 30 * 86_400_000).toISOString();

class Socket {
  static all: Socket[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  protocol = "yaarian.v1";
  closed = false;
  constructor() { Socket.all.push(this); }
  close(): void { this.closed = true; }
}

export function startApp({ signedIn = true, locked = false, offline = false, owners = new Set<unknown>() } = {}) {
  const server = {
    /** No request arrives while set. */
    offline,
    /** The one request, as `METHOD /path`, that our server fails. */
    broken: null as string | null,
    /** A search finds nobody. */
    nobody: false,
    /** Every request that was sent. */
    asked: [] as string[],
    profile: signedIn ? card(ME, "me_here") : null,
    friends: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }],
    requests: [
      makeRequest({ from: accountFor("L"), expiresAt: in30Days() }),
      makeRequest({ id: "freq_GGGGGGGGGGGGGGGGGGGGGG", from: "acct_HHHHHHHHHHHHHHHHHHHHHH", expiresAt: in30Days() }),
    ],
    messages: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)],
    /** Each is our server's answer to every signed-in request while it is set. */
    refusal: null as null | "suspended" | "client_too_old" | "unauthorized",
    /** Optional bio override by account id for discovery/profile reads. */
    bios: {} as Record<string, string>,
    /** The next registration is asked about an account that this phone has already. */
    existing: false,
  };

  const answer = (line: string, headers: Headers, body: Record<string, string>): Response => {
    const [method, path] = line.split(" ") as [string, string];
    if (line === "GET /v1/account/status") {
      return jsonResponse(server.refusal === "suspended" ? { status: "suspended", until: null, reason: "spam" } : { status: "active" });
    }
    if (line === "GET /v1/catalog") {
      return server.refusal === "client_too_old" ? no(403, "client_too_old") : jsonResponse({ interests: ["music"], languages: ["en"] });
    }
    if (line === "POST /v1/accounts") {
      if (server.existing) {
        server.existing = false;
        return new Response(JSON.stringify({ error: "conflict" }), { status: 409, headers: { "Existing-Account": "a".repeat(43) } });
      }
      if (headers.get("Invitation-Code") !== GOOD_CODE) return no(403, "invitation_required");
      return jsonResponse({ ...sessionOf("B", ME), handle: body.handle, ageAssurance: "declared" }, 201);
    }
    if (server.refusal !== null) return no(server.refusal === "unauthorized" ? 401 : 403, server.refusal);
    if (line === "POST /v1/session/renew") return jsonResponse({ expiresAt: in30Days() });
    if (line === "GET /v1/account/status") return jsonResponse({ status: "active" });
    if (line === "DELETE /v1/session" || line === "POST /v1/reports") return empty();
    if (line === "DELETE /v1/account") return jsonResponse({ eraseBy: in30Days() });
    if (line === "POST /v1/blocks") {
      server.friends = server.friends.filter((one) => one.friend !== body.accountId);
      return empty();
    }
    if (line === `DELETE /v1/friendships/${FRIENDSHIP}`) {
      server.friends = server.friends.filter((one) => one.id !== FRIENDSHIP);
      return empty();
    }
    if (line === "GET /v1/me/profile") return server.profile === null ? no(404, "not_found") : jsonResponse(server.profile);
    if (line === "PUT /v1/me/profile") {
      const prior = server.profile as Record<string, unknown> | null;
      const next = { ...card(ME, "me_here"), ...(prior?.bio === undefined ? {} : { bio: prior.bio }), ...body } as Record<string, unknown>;
      if (next.bio === null) delete next.bio;
      server.profile = next as ReturnType<typeof card>;
      return jsonResponse(server.profile);
    }
    if (line === "GET /v1/discovery") {
      if (server.nobody) return jsonResponse({ items: [], nextCursor: null });
      const first = body.cursor === undefined;
      const base = first ? card(OTHER, "quiet_owl") : card(accountFor("K"), "slow_hare");
      const bio = server.bios[base.accountId];
      return jsonResponse({ items: [bio === undefined ? base : { ...base, bio }], nextCursor: first ? "next" : null });
    }
    if (method === "GET" && path.startsWith("/v1/profiles/")) {
      const id = path.slice("/v1/profiles/".length);
      const base = card(id, "quiet_owl");
      const bio = server.bios[id];
      return jsonResponse(bio === undefined ? base : { ...base, bio });
    }
    if (line === "GET /v1/friendships") return jsonResponse({ items: server.friends });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: server.requests });
    if (line === "POST /v1/friend-requests") {
      return jsonResponse(makeRequest({ id: "freq_JJJJJJJJJJJJJJJJJJJJJJ", from: ME, to: body.to, expiresAt: in30Days() }));
    }
    if (method === "POST" && path.endsWith("/actions")) {
      const request = server.requests.find((one) => one.id === body.requestId)!;
      const done = { ...request, status: body.action === "accept" ? ("accepted" as const) : ("declined" as const) };
      server.requests = server.requests.map((one) => (one.id === done.id ? done : one));
      return jsonResponse(done);
    }
    if (line === `GET /v1/friendships/${FRIENDSHIP}/messages`) {
      return server.friends.length === 0 ? no(404, "not_found") : jsonResponse({ items: server.messages });
    }
    if (line === `POST /v1/friendships/${FRIENDSHIP}/messages`) {
      const message = { ...makeMessage("def", "2026-12-24T01:00:00.000Z"), text: body.text };
      server.messages = [...server.messages, message];
      return jsonResponse(message);
    }
    throw new Error(`the walk has no answer for ${line}`);
  };
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length).split("?")[0]}`;
    server.asked.push(line);
    if (server.offline) throw new TypeError("Network request failed");
    if (server.broken === line) return no(500, "internal");
    return answer(line,new Headers(init.headers), init.body === undefined ? Object.fromEntries(new URL(url).searchParams) : JSON.parse(init.body as string));
  }) as unknown as typeof fetch;

  Socket.all = [];
  const phone = globalThis as { WebSocket: unknown };
  const realSocket = phone.WebSocket;
  phone.WebSocket = Socket;
  const fronts = new Set<(state: string) => void>();
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (state: string) => void) => {
    fronts.add(heard);
    return { remove: () => void fronts.delete(heard) };
  }) as never);
  const disk = memoryStorage({ "yaarian.installId": INSTALL_ID, ...(signedIn ? { "yaarian.session": JSON.stringify(sessionOf("A", ME)) } : {}) });
  const store = new SessionStore(disk, () => INSTALL_ID);
  /** The next read of the sign-in fails, as a phone's secure storage can. */
  const lock = () => {
    const failed = Promise.reject(new Error("locked"));
    failed.catch(() => undefined);
    disk.gates.set("get yaarian.session", failed);
  };
  if (locked) lock();
  const app = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }), owners);

  const socket = () => Socket.all.filter((one) => !one.closed).at(-1)!;
  /** The app goes out of front and comes back. */
  const away = async () => {
    for (const state of ["background", "active"]) {
      for (const heard of [...fronts]) heard(state);
      await app.pass();
    }
  };
  const online = async () => {
    socket().onopen!();
    await app.pass();
  };
  /** The socket is lost, and after the app's wait a new one opens. */
  const reconnect = async () => {
    socket().onclose!();
    await app.pass(6_000); // the longest first wait (T-052 A7f)
    await online();
  };
  const unmount = () => {
    appOwnerFor(store, { origins: ORIGINS, fetchImpl }).auth.connectionOpened(); // app-level watch outlives the unmounted screen (D-342)
    app.unmount();
    phone.WebSocket = realSocket;
  };
  return { ...app, unmount, server, lock, away, online, reconnect };
}
export type App = ReturnType<typeof startApp>;
