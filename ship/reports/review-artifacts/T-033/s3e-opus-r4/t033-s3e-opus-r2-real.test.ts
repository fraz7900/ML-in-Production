/**
 * T-033 S3e, second review at 6e48b50a: the whole signed-in app with REAL React (package test-renderer), so effects,
 * clean-ups, subscriptions and re-renders are the real ones. Tests marked RED state what the person should get and fail.
 */
import * as React from "react";
import { act } from "react";

import { ApiError } from "@app/src/api/errors";
import { ApiClient } from "@app/src/api/client";
import { EventBus } from "@app/src/events/bus";
import { SignedInApp } from "@app/src/SignedInApp";
import { SessionScope } from "@app/src/sync/sessionScope";
import { blockEvent, CALL_B, callEvent, incoming, ringing, FakeClock } from "@app/test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME } from "@app/test-support/fixtures";
import { deferred, sessionOf } from "@app/test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createRoot } = require("test-renderer") as { createRoot: () => { render: (e: React.ReactElement) => void; unmount: () => void; container: Node } };
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Node { type: string; props: Record<string, unknown>; children: (Node | string)[] }
const all = (node: Node | string): Node[] => (typeof node === "string" ? [] : [node, ...node.children.flatMap(all)]);
const text = (node: Node | string): string => (typeof node === "string" ? node : node.children.map(text).join(""));
const lines = (node: Node): string[] => all(node).filter((n) => n.type === "Text").map(text).filter((t) => t !== "");

const KIM = "acct_KKKKKKKKKKKKKKKKKKKKKK";
const KIM_FRIENDSHIP = "frnd_KKKKKKKKKKKKKKKKKKKKKK";

function world() {
  const sent: { kind: string; input: unknown; reply: ReturnType<typeof deferred<void>> }[] = [];
  const request = (kind: string) => (input: unknown) => {
    const reply = deferred<void>();
    sent.push({ kind, input, reply });
    return reply.promise;
  };
  const card = { accountId: ME, handle: "me", languages: ["en"], interests: ["chess"] };
  const api = {
    block: request("block"),
    report: request("report"),
    listFriends: async () => ({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "Sam" }, { id: KIM_FRIENDSHIP, friend: KIM, friendHandle: "Kim" }] }),
    getCatalog: async () => ({ interests: ["chess"], languages: ["en"] }),
    getMyProfile: async () => card,
    listMessages: async () => ({ items: [] }),
    discover: async () => ({ items: [{ accountId: FRIEND, handle: "Sam", languages: ["en"], interests: ["chess"] }], nextCursor: null }),
  };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const element = () =>
    React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never });
  const open = async () => {
    const root = createRoot();
    await act(async () => root.render(element()));
    const see = () => lines(root.container);
    const button = (label: string) => {
      const target = all(root.container).filter((n) => n.props.accessibilityRole === "button" && text(n) === label).at(-1);
      if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
      return target;
    };
    const fire = (target: Node) => {
      const props = target.props as { onPress?: () => void; onClick?: (e: unknown) => void };
      if (props.onPress !== undefined) props.onPress();
      else props.onClick?.({ stopPropagation: () => undefined });
    };
    const press = async (label: string) => {
      const target = button(label);
      await act(async () => fire(target));
    };
    return { see, press, button, fire, close: async () => act(async () => root.unmount()) };
  };
  const fail = async (index: number, error = new ApiError("network", 0)) => act(async () => sent[index]!.reply.reject(error));
  const succeed = async (index: number) => act(async () => sent[index]!.reply.resolve());
  const publish = async (event: unknown) => act(async () => scope.bus.publish(event as never));
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const ring = async (extra: Record<string, unknown> = {}) =>
    publish(ringing({ ...incoming(new FakeClock()), createdAt: at(0), ringExpiresAt: at(60_000), ...extra } as never));
  return { scope, sent, open, fail, succeed, publish, ring };
}

const say = (title: string, seen: readonly string[]) => process.stdout.write(`\n[${title}]\n   ${seen.join("\n   ")}\n`);
const aboutIt = (seen: readonly string[]) => seen.filter((line) => /may not|don't know if|can't reach/i.test(line));

describe("621 the failure was put on the chat or the profile, and the screen is taken down and built again (S3c)", () => {
  test("RED chat, block: it fails while the chat is there (the app may be in the background), then the rebuild", async () => {
    const w = world();
    const first = await w.open();
    await first.press("Sam");
    await first.press("Block");
    await w.fail(0);
    expect(aboutIt(first.see())).toHaveLength(1); // the precondition: it was said, on a screen nobody may have looked at
    await first.close();
    const second = await w.open();
    say("621 chat, after the rebuild", second.see());
    expect(aboutIt(second.see())).not.toEqual([]);
  });

  test("RED chat, report: the same", async () => {
    const w = world();
    const first = await w.open();
    await first.press("Sam");
    await first.press("Report");
    await first.press("Harassment");
    await first.press("Send report");
    await w.fail(0);
    expect(aboutIt(first.see())).toHaveLength(1);
    await first.close();
    expect(aboutIt((await w.open()).see())).not.toEqual([]);
  });

  test("RED profile, block: the same", async () => {
    const w = world();
    const first = await w.open();
    await first.press("Find friends");
    await first.press("chess");
    await first.press("Browse");
    await first.press("Samen · chess");
    await first.press("Block");
    await w.fail(0);
    expect(aboutIt(first.see())).toHaveLength(1);
    await first.close();
    expect(aboutIt((await w.open()).see())).not.toEqual([]);
  });

  test("control: on a call the same order is told again after the rebuild (582)", async () => {
    const w = world();
    const first = await w.open();
    await w.ring();
    await first.press("Block");
    await w.fail(0);
    expect(aboutIt(first.see())).toHaveLength(1);
    await first.close();
    expect(aboutIt((await w.open()).see())).toHaveLength(1);
  });

  test("control: the chat is rebuilt BEFORE the failure: the box says it", async () => {
    const w = world();
    const first = await w.open();
    await first.press("Sam");
    await first.press("Block");
    await first.close();
    const second = await w.open();
    await w.fail(0);
    expect(aboutIt(second.see())).toEqual(["We don't know if Sam is blocked. Try again."]);
  });
});

describe("a chat beneath an incoming call", () => {
  test("it fails beneath the call; after the call the chat still says it", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.ring({ id: CALL_B, caller: KIM, friendshipId: KIM_FRIENDSHIP });
    say("Kim rings over the chat with Sam", app.see());
    await w.fail(0);
    await app.press("Decline");
    await app.press("Close");
    expect(aboutIt(app.see())).toHaveLength(1);
  });
});

describe("622 the server's own word on the chat that asked", () => {
  test("RED block.applied came first, then the 503: the chat must not say that the person may not be blocked", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.publish(blockEvent(FRIEND));
    await w.fail(0, new ApiError("internal", 503));
    say("622 the chat, after block.applied and the 503", app.see());
    expect(aboutIt(app.see())).toEqual([]);
  });

  test("the other order (named by the author): the message goes, the chat stays", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.fail(0, new ApiError("internal", 503));
    await w.publish(blockEvent(FRIEND));
    say("block.applied after the message", app.see());
    expect(aboutIt(app.see())).toEqual([]);
  });
});

describe("623 a request that never gets an answer", () => {
  test("RED the client sets no time limit on a block", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "t", fetchImpl: (() => new Promise(() => undefined)) as unknown as typeof fetch });
    let ended = false;
    void client.block({ accountId: FRIEND }).then(() => (ended = true), () => (ended = true));
    await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
    jest.useRealTimers();
    expect(ended).toBe(true);
  });
});

describe("on a call", () => {
  test("Block twice, both fail: one message on the call, no box; then Kim rings: the box names Sam", async () => {
    const w = world();
    const app = await w.open();
    await w.ring();
    await app.press("Block");
    await w.fail(0);
    await app.press("Block");
    await w.fail(1);
    say("ended call, Block pressed twice", app.see());
    await w.ring({ id: CALL_B, caller: KIM, friendshipId: KIM_FRIENDSHIP });
    say("then Kim rings", app.see());
    expect(app.see()).toContain("We don't know if Sam is blocked. Try again.");
    expect(w.sent).toHaveLength(2);
  });

  test("624 RED Sam's block failed twice on his ended call; Kim rings: her screen must not say it of her", async () => {
    const w = world();
    const app = await w.open();
    await w.ring();
    await app.press("Block");
    await w.fail(0);
    await app.press("Block");
    await w.fail(1);
    await w.ring({ id: CALL_B, caller: KIM, friendshipId: KIM_FRIENDSHIP });
    expect(app.see()).toContain("We don't know if Sam is blocked. Try again.");
    expect(app.see()).not.toContain("We don't know if this person is blocked. Please try again.");
  });

  test("624 RED the report form opened on Sam's call must not stand ready on Kim's", async () => {
    const w = world();
    const app = await w.open();
    await w.ring();
    await app.press("Report");
    await app.press("Harassment");
    await w.publish(callEvent("call.cancelled"));
    await w.ring({ id: CALL_B, caller: KIM, friendshipId: KIM_FRIENDSHIP });
    expect(app.see()).toContain("Kim is calling you");
    expect(app.see()).not.toContain("Send report");
  });

  test("624 what the panel carries over from Sam's call to Kim's (prints it)", async () => {
    const w = world();
    const app = await w.open();
    await w.ring();
    await app.press("Report");
    await app.press("Harassment");
    await app.press("Send report");
    await app.press("Decline");
    await w.ring({ id: CALL_B, caller: KIM, friendshipId: KIM_FRIENDSHIP });
    await w.fail(0);
    say("624 Sam's report fails while Kim rings", app.see());
    if (!app.see().includes("Send report")) return; // repaired: the form does not stand open
    await app.press("Send report");
    say("624 Send report on Kim's call sent", [JSON.stringify(w.sent.at(-1)!.input)]);
  });

  test("sign-out while the ended call says it: nothing is left", async () => {
    const w = world();
    const app = await w.open();
    await w.ring();
    await app.press("Block");
    await w.fail(0);
    await act(async () => w.scope.drain());
    say("after the drain", app.see());
    expect(aboutIt(app.see())).toEqual([]);
  });
});
