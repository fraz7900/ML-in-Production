import type { CallConsentState } from "@yaarian/shared";

import { ApiClient } from "../src/api/client";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { ScopeOwner } from "../src/sync/sessionScope";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { FRIENDSHIP, INSTALL_ID, jsonResponse } from "./fixtures";
import { deferred, memoryStorage, sessionOf, type MemoryStorage } from "./storageFakes";

export const consentState = (mine: boolean, mutual = false): CallConsentState =>
  ({ friendshipId: FRIENDSHIP, warmedUp: true, mine, mutual }) as CallConsentState;

export type Deferred<T> = ReturnType<typeof deferred<T>>;

/** A consent API whose every GET and PUT is answered by the test. */
export function consentFake() {
  const puts: { enabled: boolean; answer: Deferred<CallConsentState> }[] = [];
  const gets: Deferred<CallConsentState>[] = [];
  const api = {
    getCallConsent: jest.fn(() => {
      const answer = deferred<CallConsentState>();
      gets.push(answer);
      return answer.promise;
    }),
    setCallConsent: jest.fn((input: { enabled: boolean }) => {
      const answer = deferred<CallConsentState>();
      puts.push({ enabled: input.enabled, answer });
      return answer.promise;
    }),
  };
  return { api, puts, gets };
}

/** What `ApiClient.forSession` is to the scope: hands out the fake whatever the token. */
export const rootOf = (api: object) => ({ forSession: jest.fn(() => api) });

/** A timer the test fires by hand: `fire(ms)` runs every pending timer scheduled with that delay. */
export function manualSchedule() {
  const timers: { run: () => void; delayMs: number; live: boolean }[] = [];
  return {
    schedule: (run: () => void, delayMs: number) => {
      const timer = { run, delayMs, live: true };
      timers.push(timer);
      return () => {
        timer.live = false;
      };
    },
    live: (delayMs: number) => timers.filter((timer) => timer.live && timer.delayMs === delayMs).length,
    fire: (delayMs: number) => {
      for (const timer of timers.filter((item) => item.live && item.delayMs === delayMs)) {
        timer.live = false;
        timer.run();
      }
    },
  };
}

/** A real `ApiClient` over a fetch whose every request is answered by the test (to exercise the 401 path). */
export function routedClient() {
  const calls: { method: string; body: unknown; answer: Deferred<Response> }[] = [];
  const fetchImpl = ((_url: string, init: RequestInit) => {
    const answer = deferred<Response>();
    calls.push({ method: init.method ?? "GET", body: init.body === undefined ? undefined : JSON.parse(String(init.body)), answer });
    return answer.promise;
  }) as unknown as typeof fetch;
  const client = new ApiClient({ baseUrl: "http://127.0.0.1:3000", getToken: () => null, fetchImpl });
  return {
    client,
    gets: () => calls.filter((call) => call.method === "GET"),
    puts: () => calls.filter((call) => call.method === "PUT"),
    /** The `POST .../confirm` requests of the v2 consent exchange. */
    posts: () => calls.filter((call) => call.method === "POST"),
    reply: (call: { answer: Deferred<Response> }, state: object) => call.answer.resolve(jsonResponse(state)),
    unauthorized: (call: { answer: Deferred<Response> }) => call.answer.resolve(jsonResponse({ error: "unauthorized" }, 401)),
  };
}

export const REGISTER_FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };

/** An app registered as account A, with its scope owned the way AppRoot owns it. */
export async function signedInApp(
  root: object,
  options: { storage?: MemoryStorage; schedule?: ReturnType<typeof manualSchedule>["schedule"]; consentProtocol?: 1 | 2 } = {},
) {
  const storage = options.storage ?? memoryStorage({ "yaarian.installId": INSTALL_ID });
  const rejections: string[] = [];
  let app: AuthController | null = null;
  const owner = new ScopeOwner(
    root as never,
    (token) => {
      rejections.push(token);
      void app?.sessionRejected(token);
    },
    options.schedule,
    { consentProtocol: options.consentProtocol ?? 1 },
  );
  app = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...sessionOf("A"), ageAssurance: "declared" }) as never, undefined, owner);
  await app.load();
  await app.register(REGISTER_FORM);
  const scope = owner.current()!; // kept here: the owner lets go of a closed scope
  return { app, owner, storage, rejections, scope: () => scope };
}
