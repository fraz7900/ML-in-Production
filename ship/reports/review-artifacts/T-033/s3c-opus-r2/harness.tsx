/** One phone: one storage, one store, one fetch; as many real React roots (screens) as a test wants. */
import * as React from "react";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { AppRoot } from "@app/App";
import { SessionStore, type StoredSession } from "@app/src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "@support/fixtures";
import { memoryStorage, sessionOf } from "@support/storageFakes";

export const DAY = 24 * 60 * 60 * 1000;
export const KEY = "yaarian.session";
export const iso = (ms: number): string => new Date(ms).toISOString();
export const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
export const signedInAs = (letter: string, days: number): StoredSession => ({ ...sessionOf(letter), expiresAt: iso(Date.now() + days * DAY) });
export const status = (code: number) => new Response(null, { status: code });
export const unauthorized = () => jsonResponse({ error: "unauthorized" }, 401);

export interface Sent {
  method: string;
  path: string;
  token: string | null;
  body: unknown;
}
export type Reply = (sent: Sent, init: RequestInit) => Promise<Response>;

/** Every socket ever made; `live` ones are not closed. */
export class FakeSocket {
  static all: FakeSocket[] = [];
  closed = false;
  protocol = "yaarian.v1";
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    public url: string,
    public protocols: string[],
  ) {
    FakeSocket.all.push(this);
  }
  close() {
    this.closed = true;
  }
  static live = () => FakeSocket.all.filter((s) => !s.closed);
}
(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;

export const settle = async () => {
  for (let i = 0; i < 4; i += 1) await act(async () => void (await new Promise((resolve) => setImmediate(resolve))));
};

const PROFILE = { accountId: sessionOf("A").accountId, handle: "chai_lover", interests: ["cricket"], languages: ["ur"], introPromptId: "hi_connect" };

/** Answers for the ordinary signed-in requests, so the real SignedInApp gets past its loading screen. */
export const ordinary = (sent: Sent): Response => {
  if (sent.path === "/v1/session" && sent.method === "DELETE") return status(204);
  if (sent.path.endsWith("/renew")) return jsonResponse({ expiresAt: iso(Date.now() + 30 * DAY) }, 200);
  if (sent.path === "/v1/friendships") return jsonResponse({ items: [] }, 200);
  if (sent.path === "/v1/me/profile" || sent.path === "/v1/profiles/me") return jsonResponse(PROFILE, 200);
  return status(503);
};

export function phone(reply: Reply, stored?: StoredSession, storage = memoryStorage({ "yaarian.installId": INSTALL_ID, ...(stored === undefined ? {} : { [KEY]: JSON.stringify(stored) }) })) {
  const store = new SessionStore(storage, () => INSTALL_ID);
  const sent: Sent[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    const line: Sent = {
      method: String(init.method),
      path: url.slice(ORIGINS.http.length),
      token: headers.Authorization?.slice("Bearer ".length) ?? null,
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
    };
    sent.push(line);
    return reply(line, init);
  }) as unknown as typeof fetch;

  const show = async (options: { strict?: boolean } = {}) => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const tree = <AppRoot origins={{ ...ORIGINS }} store={store} fetchImpl={fetchImpl} />;
    await act(async () => root.render(options.strict === true ? <StrictMode>{tree}</StrictMode> : tree));
    await settle();
    const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === label);
    const press = async (label: string) => {
      const found = button(label);
      if (found === undefined) throw new Error(`no button "${label}" in: ${host.textContent}`);
      await act(async () => found.click());
      await settle();
    };
    return {
      host,
      text: () => host.textContent ?? "",
      button,
      press,
      signOut: async () => {
        if (button("Settings") !== undefined) await press("Settings");
        await press([...host.querySelectorAll("button")].map((b) => b.textContent ?? "").find((t) => t.startsWith("Sign out"))!);
      },
      register: async (handle = "chai_lover") => {
        const input = host.querySelector("input")!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, handle);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        document.body.appendChild(host);
        for (const toggle of [...host.querySelectorAll<HTMLButtonElement>("button[data-switch]")]) await act(async () => toggle.click());
        await press("Continue");
      },
      leave: async () => {
        await act(async () => root.unmount());
        host.remove();
      },
    };
  };
  const count = (method: string, path: string) => sent.filter((s) => s.method === method && s.path === path).length;
  const saved = (): string | null => {
    const raw = storage.data.get(KEY);
    return raw === undefined ? null : (JSON.parse(raw) as StoredSession).sessionToken;
  };
  return { storage, store, sent, fetchImpl, show, count, saved };
}
