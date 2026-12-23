/**
 * T-033 S3e, last review at 4ab81c1e: the whole signed-in app with REAL React (package test-renderer).
 * Run from projects/yaarian: node_modules/.bin/jest --maxWorkers=2 -c <this folder>/jest.cjs t033-s3e-opus-r4-real
 */
import * as React from "react";
import { act } from "react";

import { ApiError } from "@app/src/api/errors";
import { ApiClient } from "@app/src/api/client";
import { EventBus } from "@app/src/events/bus";
import { SignedInApp } from "@app/src/SignedInApp";
import { SessionScope } from "@app/src/sync/sessionScope";
import { FRIEND, FRIENDSHIP, ME } from "@app/test-support/fixtures";
import { incoming, ringing, FakeClock } from "@app/test-support/callFakes";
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
const MSG_1 = "msg_AAAAAAAAAAAAAAAAAAAAAA";
const MSG_2 = "msg_BBBBBBBBBBBBBBBBBBBBBB";
const THANKS = "Thanks, we received your report.";

type Request = { kind: string; input: Record<string, unknown>; reply: ReturnType<typeof deferred<void>> };

function world(overrides: (base: Record<string, unknown>) => object = (base) => base) {
  const sent: Request[] = [];
  const request = (kind: string) => (input: Record<string, unknown>) => {
    const reply = deferred<void>();
    sent.push({ kind, input, reply });
    return reply.promise;
  };
  let friendReads = 0;
  const base = {
    block: request("block"),
    report: request("report"),
    listFriends: async () => {
      friendReads += 1;
      return { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "Sam" }, { id: KIM_FRIENDSHIP, friend: KIM, friendHandle: "Kim" }] };
    },
    listFriendRequests: async () => ({ items: [] }),
    getCatalog: async () => ({ interests: ["chess"], languages: ["en"] }),
    getMyProfile: async () => ({ accountId: ME, handle: "me", languages: ["en"], interests: ["chess"] }),
    listMessages: async () => ({
      items: [
        { id: MSG_1, friendshipId: FRIENDSHIP, from: FRIEND, sender: FRIEND, senderId: FRIEND, text: "first bad message", createdAt: "2026-12-23T10:00:00.000Z", sentAt: "2026-12-23T10:00:00.000Z" },
        { id: MSG_2, friendshipId: FRIENDSHIP, from: FRIEND, sender: FRIEND, senderId: FRIEND, text: "second bad message", createdAt: "2026-12-23T10:01:00.000Z", sentAt: "2026-12-23T10:01:00.000Z" },
      ],
    }),
    discover: async () => ({ items: [{ accountId: FRIEND, handle: "Sam", languages: ["en"], interests: ["chess"] }], nextCursor: null }),
  };
  const scope = new SessionScope({ api: overrides(base) as never, bus: new EventBus() });
  const element = () =>
    React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never });
  const open = async () => {
    const root = createRoot();
    await act(async () => root.render(element()));
    const see = () => lines(root.container);
    /** `nth` counts from the top; without it the last one is pressed. */
    const press = async (label: string, nth = -1) => {
      const target = all(root.container).filter((n) => n.props.accessibilityRole === "button" && text(n) === label).at(nth);
      if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
      const props = target.props as { onPress?: () => void; onClick?: (e: unknown) => void };
      await act(async () => (props.onPress !== undefined ? props.onPress() : props.onClick?.({ stopPropagation: () => undefined })));
    };
    const type = async (value: string) => {
      const field = all(root.container).find((n) => typeof n.props.onChangeText === "function" || typeof n.props.onChange === "function")!;
      const props = field.props as { onChangeText?: (t: string) => void; onChange?: (e: unknown) => void };
      await act(async () => (props.onChangeText !== undefined ? props.onChangeText(value) : props.onChange?.({ nativeEvent: { text: value } })));
    };
    return { see, press, type, tree: () => root.container, close: async () => act(async () => root.unmount()) };
  };
  const fail = async (index: number, error = new ApiError("network", 0)) => act(async () => sent[index]!.reply.reject(error));
  const succeed = async (index: number) => act(async () => sent[index]!.reply.resolve());
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const ring = async () =>
    act(async () => scope.bus.publish(ringing({ ...incoming(new FakeClock()), createdAt: at(0), ringExpiresAt: at(60_000) } as never) as never));
  return { scope, sent, open, fail, succeed, ring, friendReads: () => friendReads };
}

const say = (title: string, seen: readonly string[]) => process.stdout.write(`\n[${title}]\n   ${seen.join("\n   ")}\n`);
const aboutBlock = (seen: readonly string[]) => seen.filter((line) => /may not be blocked|don't know if/i.test(line));
const aboutReport = (seen: readonly string[]) => seen.filter((line) => /report about .* may not/i.test(line));

describe("A. 642: a report about one message, then a report about ANOTHER message", () => {
  async function twoMessages() {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Report message", 0);
    await app.press("Report");
    await app.press("Someone under 18");
    await app.press("Send report");
    await w.fail(0);
    await app.press("Report message", 1);
    await app.press("Spam or scam");
    await app.press("Send report");
    return { w, app };
  }

  test("A1 the first failed, the second one works, Back: is the person told that the first may not have been sent?", async () => {
    const { w, app } = await twoMessages();
    expect(w.sent.map((item) => [item.input.messageId, item.input.category])).toEqual([[MSG_1, "minor_safety"], [MSG_2, "spam_or_scam"]]);
    await w.succeed(1);
    say("A1 the chat", app.see());
    expect(app.see()).toContain(THANKS);
    await app.press("Back");
    say("A1 after Back", app.see());
    expect(aboutReport(app.see())).toHaveLength(1);
  });

  test("A2 both fail, Back, Try again: are both sent again?", async () => {
    const { w, app } = await twoMessages();
    await w.fail(1);
    await app.press("Back");
    await app.press("Try again");
    expect(w.sent.slice(2).map((item) => item.input.messageId).sort()).toEqual([MSG_1, MSG_2]);
  });

  test("A3 the first is still under way when the second is sent, then fails: told after Back", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Report message", 0);
    await app.press("Report");
    await app.press("Someone under 18");
    await app.press("Send report");
    await app.press("Report message", 1);
    await app.press("Send report");
    await w.fail(0);
    await w.succeed(1);
    await app.press("Back");
    expect(aboutReport(app.see())).toHaveLength(1);
  });
});

describe("B. the box after Back, with the new rule", () => {
  test("B1 a report fails, Back, the chat again, another reason works: does the box still doubt it?", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Report");
    await app.press("Harassment");
    await app.press("Send report");
    await w.fail(0);
    await app.press("Back");
    await app.press("Sam");
    await app.press("Report");
    await app.press("Hate");
    await app.press("Send report");
    await w.succeed(1);
    say("B1", app.see());
    expect(app.see()).toContain(THANKS);
    expect(aboutReport(app.see())).toEqual([]);
  });

  test("B2 box, the chat again, Block fails again: said how often? Close on the box, Back: does it come back?", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.fail(0);
    await app.press("Back");
    expect(aboutBlock(app.see())).toHaveLength(1);
    await app.press("Sam");
    await app.press("Block");
    await w.fail(1);
    say("B2 the chat with the box", app.see());
    await app.press("Close");
    await app.press("Back");
    say("B2 after Close and Back", app.see());
    expect(aboutBlock(app.see())).toEqual([]);
  });

  test("B3 Close ends it: chat, tabs and a new build do not bring it back", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.fail(0);
    await app.press("Back");
    await app.press("Close");
    await app.press("Sam");
    await app.press("Back");
    await app.press("Requests");
    await app.press("Friends");
    await app.close();
    expect(aboutBlock((await w.open()).see())).toEqual([]);
  });

  test("B4 two people: the box stands under Kim's chat and names Sam; one box; both names in turn", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.fail(0);
    await app.press("Back");
    await app.press("Kim");
    expect(aboutBlock(app.see())).toEqual(["We don't know if Sam is blocked. Try again."]);
    await app.press("Block");
    await w.fail(1);
    await app.press("Back");
    expect(aboutBlock(app.see())).toEqual(["We don't know if Kim is blocked. Try again."]);
    expect(app.see()).toContain("and 1 more");
    await app.press("Close");
    expect(aboutBlock(app.see())).toEqual(["We don't know if Sam is blocked. Try again."]);
    await app.press("Close");
    expect(aboutBlock(app.see())).toEqual([]);
  });

  test("B5 the box under Sam's own chat; the box's Try again works: the chat closes and nothing is left", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.fail(0);
    await app.press("Back");
    await app.press("Sam");
    await app.press("Try again");
    await w.succeed(1);
    expect(aboutBlock(app.see())).toEqual([]);
    expect(app.see()).not.toContain("Send");
  });

  test("B6 the box's Try again while Kim's chat is open with a draft: Kim's chat and the draft stay", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.fail(0);
    await app.press("Back");
    await app.press("Kim");
    await app.type("hello Kim");
    await app.press("Try again");
    await w.succeed(1);
    expect(app.see()).toContain("Send");
    expect(all(app.tree()).some((n) => n.props.value === "hello Kim")).toBe(true);
  });

  test("B7 a block fails, a new Block works in time: nothing after the chat closes", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.fail(0);
    await app.press("Block");
    await w.succeed(1);
    expect(aboutBlock(app.see())).toEqual([]);
  });

  test("B8 the friend is gone from the list (block.applied): the box goes", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.fail(0);
    await app.press("Back");
    await act(async () => w.scope.bus.publish({ v: 1, type: "block.applied", accountId: FRIEND } as never));
    expect(aboutBlock(app.see())).toEqual([]);
  });
});

describe("C. 643: a late success with the real client", () => {
  async function late() {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask", "Date"] });
    const answers: ((response: Response) => void)[] = [];
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "t", fetchImpl: (() => new Promise((resolve) => answers.push(resolve))) as unknown as typeof fetch });
    const w = world((base) => ({ ...base, block: (input: unknown) => client.block(input), report: (input: unknown) => client.report(input), lateSuccess: client.lateSuccess }));
    const app = await w.open();
    const wait = async () => act(async () => void (await jest.advanceTimersByTimeAsync(30_000)));
    const answer = async (index = 0, status = 204) => act(async () => answers[index]!(new Response(status === 204 ? null : "{}", { status })));
    return { w, app, wait, answer, answers };
  }
  afterEach(() => jest.useRealTimers());

  test("C1 Kim's chat with a draft is open when Sam's late success comes: it stays, with the draft", async () => {
    const t = await late();
    await t.app.press("Sam");
    await t.app.press("Block");
    await t.wait();
    await t.app.press("Back");
    await t.app.press("Kim");
    await t.app.type("hello Kim");
    expect(aboutBlock(t.app.see())).toHaveLength(1);
    await t.answer();
    expect(aboutBlock(t.app.see())).toEqual([]);
    expect(t.app.see()).toContain("Send");
    expect(all(t.app.tree()).some((n) => n.props.value === "hello Kim")).toBe(true);
  });

  test("C2 after sign-out: a late success does nothing and throws nothing", async () => {
    const t = await late();
    await t.app.press("Sam");
    await t.app.press("Block");
    await t.wait();
    const reads = t.w.friendReads();
    await act(async () => t.w.scope.close());
    await t.answer();
    expect(t.w.friendReads()).toBe(reads);
    expect(t.app.see()).toContain("Send");
  });

  test("C3 a second Block is under way when the first one's late success comes, then the second fails: nothing says a failure", async () => {
    const t = await late();
    await t.app.press("Sam");
    await t.app.press("Block");
    await t.wait();
    await t.app.press("Block");
    await t.answer(0);
    expect(t.app.see()).not.toContain("Send");
    await t.answer(1, 503);
    expect(aboutBlock(t.app.see())).toEqual([]);
  });

  test("C4 a late success of a REPORT does not close the chat", async () => {
    const t = await late();
    await t.app.press("Sam");
    await t.app.press("Report");
    await t.app.press("Hate");
    await t.app.press("Send report");
    await t.wait();
    await t.answer();
    say("C4", t.app.see());
    expect(t.app.see()).toContain("Send");
  });

  test("C5 Sam's profile is open and another tab was not touched: the late success closes the profile only", async () => {
    const t = await late();
    await t.app.press("Find friends");
    await t.app.press("chess");
    await t.app.press("Browse");
    await t.app.press("Samen · chess");
    await t.app.press("Block");
    await t.wait();
    await t.answer();
    expect(t.app.see()).toContain("Browse");
    expect(aboutBlock(t.app.see())).toEqual([]);
  });

  test("C6 a call from Sam covers Sam's chat: the late success leaves the call alone", async () => {
    const t = await late();
    await t.app.press("Sam");
    await t.app.press("Block");
    await t.wait();
    await t.w.ring();
    expect(t.app.see()).toContain("Decline");
    await t.answer();
    say("C6", t.app.see());
    expect(t.app.see()).toContain("Decline");
  });
});
