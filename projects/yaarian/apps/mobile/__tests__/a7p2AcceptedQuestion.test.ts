// T-052 A7p2: real-app tests for F-T-055-152, 154, and 155 (acceptedQuestion single loader + navGen fence).
import { mount } from "../test-support/realApp/mount";
import * as React from "react";
import { ApiClient } from "../src/api/client";
import { SignedInApp } from "../src/SignedInApp";
import { startApp } from "../test-support/realApp/world";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

beforeEach(() => jest.useFakeTimers());
afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const press = async (app: ReturnType<typeof startApp>, label: string) => {
  const found = app.find(`button "${label}"`, (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
  found.props.onClick!({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined });
  await app.pass();
};

const pressMounted = async (app: ReturnType<typeof mount>, label: string) => {
  const found = app.find(`button "${label}"`, (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
  found.props.onClick!({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined });
  await app.pass();
};

const questionReq = () => ({ ...makeRequest({ from: FRIEND, introPromptId: "ask_tea" }), id: "freq_AAAAAAAAAAAAAAAAAAAAAA" });
const questionFriend = () => ({
  id: FRIENDSHIP,
  friend: FRIEND,
  friendHandle: "quiet_owl",
  since: "2026-12-01T10:00:00.000Z",
  opener: { askedBy: FRIEND, introPromptId: "ask_tea" as const },
});

describe("F-T-055-152, 154, 155: acceptedQuestion uses the single friends loader", () => {
  it("152 & 155: opens chat from the single friends reload (no second GET)", async () => {
    const app = startApp();
    try {
      await app.pass();
      await app.online();
      await app.pass();
      app.server.requests = [questionReq()];
      await press(app, "Requests");
      const beforeGets = app.server.asked.filter((u) => u === "GET /v1/friendships").length;
      app.server.friends = [questionFriend()];
      await press(app, "Accept");
      await app.pass();
      const afterGets = app.server.asked.filter((u) => u === "GET /v1/friendships").length;
      // 155: at most ONE GET /v1/friendships per Accept (no redundant extra GET).
      expect(afterGets - beforeGets).toBe(1);
      expect(app.text()).toContain("quiet_owl asked:");
    } finally {
      app.unmount();
    }
  });

  it("154: leaving Requests and returning while the Accept POST is in flight does not open the chat later", async () => {
    const post = deferred<Response>();
    const req = questionReq();
    const created = questionFriend();
    let accepted = false;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      const path = String(url).slice(ORIGINS.http.length).split("?")[0];
      const method = init?.method ?? "GET";
      if (path === "/v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
      if (path === "/v1/catalog") return jsonResponse({ interests: ["music"], languages: ["en"] });
      if (path === "/v1/friend-requests") return jsonResponse({ items: accepted ? [] : [req] });
      if (path.endsWith("/actions") && method === "POST") return post.promise;
      if (path === "/v1/friendships") return jsonResponse({ items: accepted ? [created] : [] });
      if (path.endsWith("/messages")) return jsonResponse({ items: [] });
      return jsonResponse({ error: "unexpected" }, 500);
    }) as unknown as typeof fetch;
    const api = new ApiClient({ baseUrl: ORIGINS.http, getToken: () => TOKEN, fetchImpl });
    const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn() }));
    try {
      await app.pass();
      await pressMounted(app, "Requests");
      await pressMounted(app, "Accept");
      await pressMounted(app, "Settings");
      await pressMounted(app, "Requests");
      accepted = true;
      post.resolve(jsonResponse({ ...req, status: "accepted" }));
      await app.pass();
      expect(app.text()).toContain("Requests");
      expect(app.text()).not.toContain("quiet_owl asked:");
    } finally {
      app.unmount();
    }
  });
});
