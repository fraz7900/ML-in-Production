/**
 * T-041 S5e, Opus review round 1: the REAL AppRoot, screens, call runtime, outbox and ApiClient over a fake fetch. Nothing
 * hands a panel its props by hand, so what is read here is what the person reads.
 */
import * as React from "react";
import { AccessibilityInfo } from "react-native";
import { createRoot } from "test-renderer";

import { AppRoot } from "@mobile/App";
import { SessionStore } from "@mobile/src/session/sessionStore";
import { FRIEND, FRIENDSHIP, OTHER, OTHER_FRIENDSHIP, blockEvent, callEvent, ringing } from "@mobile/test-support/callFakes";
import { makeCall } from "@mobile/test-support/fixtures";
import { accountFor, memoryStorage, sessionOf } from "@mobile/test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-000000000000" }));
jest.mock("expo-secure-store", () => ({}));
const socket: { onEvent: ((event: unknown) => void) | null } = { onEvent: null };
jest.mock("@mobile/src/events/eventSocket", () => ({
  connectEvents: (options: { onEvent: (event: unknown) => void }) => {
    socket.onEvent = options.onEvent;
    return () => undefined;
  },
}));
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const UNKNOWN = "We don't know if this person is blocked. Please try again.";
const GENERIC = "Something went wrong. Please try again.";
const friend = (id: string, account: string, handle: string) => ({ id, friend: account, friendHandle: handle, since: "2026-12-01T00:00:00.000Z" });
const sam = friend(FRIENDSHIP, FRIEND, "sam");
const ali = friend(OTHER_FRIENDSHIP, OTHER, "ali");
type Node = { props: Record<string, never>; children: (Node | string)[] };

const reply = (status: number, body?: unknown): Response =>
  ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, text: async () => (body === undefined ? "" : JSON.stringify(body)) }) as never;

async function app() {
  const server = { friends: [sam, ali] as unknown[], blocks: [] as ((response: Response | Error) => void)[] };
  const fetchImpl = (async (url: string, init: { method: string }) => {
    const path = new URL(url).pathname;
    if (path === "/v1/blocks" && init.method === "POST") {
      return await new Promise<Response>((resolve, reject) => server.blocks.push((answer) => (answer instanceof Error ? reject(answer) : resolve(answer))));
    }
    if (path === "/v1/friendships") return reply(200, { items: server.friends });
    if (path === "/v1/catalog") return reply(200, { version: 1, interests: [], languages: [] });
    if (path === "/v1/me/profile") return reply(200, { accountId: accountFor("A"), handle: "chai_lover", interests: ["cricket"], languages: ["en"] });
    if (path.endsWith("/messages")) return reply(200, { items: [] });
    return await new Promise<Response>(() => undefined);
  }) as never;
  const store = new SessionStore(memoryStorage({ "yaarian.session": JSON.stringify(sessionOf("A")), "yaarian.storage.deviceOnly": "1" }));
  const root = createRoot();
  const act = async (run: () => void) =>
    React.act(async () => {
      run();
      for (let i = 0; i < 80; i += 1) await Promise.resolve();
    });
  const origins = { http: "https://x.example.test", ws: "wss://x.example.test" };
  const show = () => act(() => root.render(React.createElement(AppRoot, { origins, store, fetchImpl, environment: "test" } as never)));
  const takeDown = () => act(() => root.render(React.createElement(React.Fragment)));
  const all = () => root.container.queryAll(() => true) as never as Node[];
  const textOf = (node: Node | string): string => (typeof node === "string" ? node : node.children.map(textOf).join(""));
  const screen = () => [...new Set(all().map(textOf))].filter((text) => text !== "");
  const says = (text: string) => screen().includes(text);
  const title = () => {
    const shown = all().find((node) => node.props.accessibilityViewIsModal === true);
    return shown === undefined ? null : textOf(shown.children[0]!);
  };
  /** The last control of that name: the call's lies over the chat's. */
  const press = (label: string) => {
    const found = all().filter((node) => typeof node.props.onClick === "function" && textOf(node) === label).at(-1);
    if (found === undefined) throw new Error(`no control "${label}" in ${JSON.stringify(screen())}`);
    return act(() => (found.props.onClick as (event: unknown) => void)({ persist: () => undefined, nativeEvent: {}, stopPropagation: () => undefined }));
  };
  const event = (value: unknown) => act(() => socket.onEvent!(value));
  const answer = (response: Response | Error, index = server.blocks.length - 1) => act(() => server.blocks[index]!(response));
  await show();
  return { server, act, show, takeDown, title, says, screen, press, event, answer };
}
const refused = (status: number, code: string) => reply(status, { error: code });
const ring = (caller: string, id?: string) =>
  ringing(makeCall({ ...(id === undefined ? {} : { id }), caller, callee: accountFor("A"), createdAt: new Date().toISOString(), ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never) as never);

let spoken: string[] = [];
beforeEach(() => {
  spoken = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void spoken.push(text));
});

describe("chat in the real app: what is said after a block", () => {
  // docs/client-sync.md (S5e): "only a 4xx answer is a refusal and keeps its own words"; the PR table says so for profile and chat.
  test.each([
    [404, "not_found", GENERIC],
    [400, "invalid_request", GENERIC],
    [429, "rate_limited", "Too many tries. Please wait a moment."],
  ])("refusal %i keeps its own words", async (status, code, words) => {
    const t = await app();
    await t.press("sam");
    await t.press("Block");
    await t.answer(refused(status, code));
    expect({ words: t.says(words), unknown: t.says(UNKNOWN) }).toEqual({ words: true, unknown: false });
  });

  test("503: unknown, spoken once; then block.applied: Blocked., spoken once", async () => {
    const t = await app();
    await t.press("sam");
    await t.press("Block");
    await t.answer(refused(503, "internal"));
    expect(t.says(UNKNOWN)).toBe(true);
    await t.event(blockEvent(FRIEND));
    expect({ blocked: t.says("Blocked."), unknown: t.says(UNKNOWN), spoken }).toEqual({ blocked: true, unknown: false, spoken: [UNKNOWN, "Blocked."] });
  });

  test("block.applied, then 503: never unknown", async () => {
    const t = await app();
    await t.press("sam");
    await t.press("Block");
    await t.event(blockEvent(FRIEND));
    await t.answer(refused(503, "internal"));
    expect(t.says(UNKNOWN)).toBe(false);
    expect(spoken).toEqual(["Blocked."]);
  });

  test("lost answer, never an event: Block again answers 204", async () => {
    const t = await app();
    await t.press("sam");
    await t.press("Block");
    await t.answer(new Error("offline"));
    expect(t.says(UNKNOWN)).toBe(true);
    await t.press("Block");
    await t.answer(reply(204));
    expect(spoken).toEqual([UNKNOWN, "Blocked."]);
  });

  test("lost answer, going back: the box has it; its proof empties the box", async () => {
    const t = await app();
    await t.press("sam");
    await t.press("Block");
    await t.answer(new Error("offline"));
    await t.press("Back");
    expect(t.says("We don't know if sam is blocked. Try again.")).toBe(true);
    await t.event(blockEvent(FRIEND));
    expect(t.says("We don't know if sam is blocked. Try again.")).toBe(false);
  });
});

describe("call in the real app", () => {
  test("a Block fails, then block.applied: what is written and spoken", async () => {
    const t = await app();
    await t.event(ring(FRIEND));
    await t.press("Block");
    await t.answer(refused(503, "internal"));
    expect(t.says(UNKNOWN)).toBe(true);
    const before = [...spoken];
    await t.press("Block");
    await t.answer(refused(503, "internal"));
    const again = [...spoken];
    await t.event(blockEvent(FRIEND));
    expect({ unknown: t.says(UNKNOWN), blocked: t.says("Blocked."), before, again, spoken }).toEqual({ unknown: false, blocked: false, before: [], again: [UNKNOWN], spoken: [UNKNOWN] });
  });

  test("control: a Block that succeeds at once, and one that succeeds after a doubt, speak no \"Blocked.\"", async () => {
    const t = await app();
    await t.event(ring(FRIEND));
    await t.press("Block");
    await t.answer(reply(204));
    const first = [...spoken];
    await t.press("Close");
    await t.event(ring(OTHER, "call_EEEEEEEEEEEEEEEEEEEEEE"));
    await t.press("Block");
    await t.answer(refused(503, "internal"));
    await t.press("Block");
    await t.answer(reply(204));
    expect({ first, spoken }).toEqual({ first: [], spoken: [] });
  });

  test("our 401 to a Block signs out: no words of a refusal are left on a screen", async () => {
    const t = await app();
    await t.press("sam");
    await t.press("Block");
    await t.answer(refused(401, "unauthorized"));
    expect({ unknown: t.says(UNKNOWN), chat: t.says("sam") }).toEqual({ unknown: false, chat: false });
  });

  test("the name through rebuilds, a block, and the next calls", async () => {
    const t = await app();
    await t.event(ring(FRIEND));
    expect(t.title()).toBe("sam");
    await t.takeDown();
    await t.show();
    expect(t.title()).toBe("sam");
    t.server.friends = [ali];
    await t.event(blockEvent(FRIEND));
    await t.takeDown();
    await t.show();
    await t.takeDown();
    await t.show();
    expect(t.title()).toBe("sam");
    await t.event(ring(OTHER, "call_EEEEEEEEEEEEEEEEEEEEEE")); // straight after, without Close
    expect(t.title()).toBe("ali");
    await t.event(callEvent("call.cancelled", "call_EEEEEEEEEEEEEEEEEEEEEE"));
    await t.event(ring(FRIEND, "call_FFFFFFFFFFFFFFFFFFFFFF")); // no friend any more: never the old name, never ali
    expect(t.title()).toBe("Your friend");
  });

  test("the call ends and is closed while the app's screen is gone: the next call has no kept name", async () => {
    const t = await app();
    await t.event(ring(FRIEND));
    expect(t.title()).toBe("sam");
    t.server.friends = [];
    await t.takeDown();
    socket.onEvent!(callEvent("call.cancelled"));
    await t.show();
    await t.event(callEvent("call.cancelled"));
    await t.press("Close");
    await t.event(ring(FRIEND, "call_FFFFFFFFFFFFFFFFFFFFFF"));
    expect(t.title()).toBe("Your friend");
  });
});
