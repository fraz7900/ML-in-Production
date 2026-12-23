/**
 * T-033 S3e, last review at a37a6c4d: the whole signed-in app with REAL React (package test-renderer). Tests marked RED
 * state what the person should get, and fail.
 * Run from projects/yaarian: node_modules/.bin/jest --maxWorkers=2 -c <this folder>/jest.cjs t033-s3e-opus-r3-real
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

type Request = { kind: string; input: unknown; reply: ReturnType<typeof deferred<void>> };

function world(overrides: (base: Record<string, unknown>) => object = (base) => base) {
  const sent: Request[] = [];
  const request = (kind: string) => (input: unknown) => {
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
    getCatalog: async () => ({ interests: ["chess"], languages: ["en"] }),
    getMyProfile: async () => ({ accountId: ME, handle: "me", languages: ["en"], interests: ["chess"] }),
    listMessages: async () => ({ items: [] }),
    discover: async () => ({ items: [{ accountId: FRIEND, handle: "Sam", languages: ["en"], interests: ["chess"] }], nextCursor: null }),
  };
  const scope = new SessionScope({ api: overrides(base) as never, bus: new EventBus() });
  const element = () =>
    React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never });
  const open = async () => {
    const root = createRoot();
    await act(async () => root.render(element()));
    const see = () => lines(root.container);
    const press = async (label: string) => {
      const target = all(root.container).filter((n) => n.props.accessibilityRole === "button" && text(n) === label).at(-1);
      if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
      const props = target.props as { onPress?: () => void; onClick?: (e: unknown) => void };
      await act(async () => (props.onPress !== undefined ? props.onPress() : props.onClick?.({ stopPropagation: () => undefined })));
    };
    return { see, press, tree: () => root.container, close: async () => act(async () => root.unmount()) };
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

async function sendReport(app: { press: (label: string) => Promise<void> }, category = "Harassment") {
  await app.press("Report");
  await app.press(category);
  await app.press("Send report");
}

describe("641 leaving counts as read although the screen no longer says the failure", () => {
  test("RED chat: Block fails, the answer to a report comes right after and takes its place, Back: nobody says it", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block"); // no sign of anything: the request hangs
    await sendReport(app);
    await w.fail(0);
    await w.succeed(1);
    say("641 the chat after both answers", app.see());
    expect(aboutBlock(app.see())).toEqual([]); // the precondition: the screen does not say it any more
    await app.press("Back");
    say("641 after Back", app.see());
    expect(aboutBlock(app.see())).not.toEqual([]);
  });

  test("RED profile: the same, left by another tab", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Find friends");
    await app.press("chess");
    await app.press("Browse");
    await app.press("Samen · chess");
    await app.press("Block");
    await sendReport(app);
    await w.fail(0);
    await w.succeed(1);
    await app.press("Friends");
    expect(aboutBlock(app.see())).not.toEqual([]);
  });

  test("RED chat: a report and a block both fail; only the block is said; Back: the report is lost", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await sendReport(app);
    await app.press("Block");
    await w.fail(0);
    await w.fail(1);
    say("641 the chat after both failures", app.see());
    await app.press("Back");
    expect(aboutReport(app.see())).not.toEqual([]);
  });

  test("control: the same order, but the screen is built again instead of Back: the box says it", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await sendReport(app);
    await w.fail(0);
    await w.succeed(1);
    await app.close();
    expect(aboutBlock((await w.open()).see())).toHaveLength(1);
  });

  test("the plain case: it fails in the chat, Back: no word anywhere (whether the person saw it: see the layout program)", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.fail(0);
    const notice = all(app.tree()).find((n) => n.type === "Text" && /may not be blocked|don't know if/.test(text(n)))!;
    say("the message's own live region", [String(notice.props.accessibilityLiveRegion ?? "none")]);
    await app.press("Back");
    say("the plain case, after Back", app.see());
    expect(aboutBlock(app.see())).toEqual([]);
  });
});

describe("642 a report that has been sent with another reason", () => {
  test("RED it fails, the person sends it with a better reason, and blocks: the box must not doubt the report", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await sendReport(app, "Harassment");
    await w.fail(0);
    await app.press("Threats or violence");
    await app.press("Send report");
    await w.succeed(1);
    expect(app.see()).toContain("Thanks, we received your report.");
    await app.press("Block");
    await w.succeed(2);
    say("642 after the report and the block have both worked", app.see());
    expect(aboutReport(app.see())).toEqual([]);
  });
});

describe("643 a late success (with the real client and its 30 seconds)", () => {
  async function late() {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask", "Date"] });
    const answers: ((response: Response) => void)[] = [];
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "t", fetchImpl: (() => new Promise((resolve) => answers.push(resolve))) as unknown as typeof fetch });
    const w = world((base) => ({ ...base, block: (input: unknown) => client.block(input), lateSuccess: client.lateSuccess }));
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    const wait = async () => act(async () => void (await jest.advanceTimersByTimeAsync(30_000)));
    const answer = async () => act(async () => answers[0]!(new Response(null, { status: 204 })));
    return { w, app, wait, answer };
  }
  afterEach(() => jest.useRealTimers());

  test("the 30 seconds bring the message, the late answer takes it away (green), RED but the chat stays open without a word", async () => {
    const t = await late();
    await t.wait();
    expect(aboutBlock(t.app.see())).toHaveLength(1);
    await t.answer();
    say("643 the chat after the late success", t.app.see());
    expect(aboutBlock(t.app.see())).toEqual([]);
    expect(t.app.see()).not.toContain("Send"); // an answer in time closes the chat with a blocked person
  });

  test("RED the person has left: the box goes, but the friends are not read again (no event came)", async () => {
    const t = await late();
    await t.app.press("Back");
    await t.wait();
    expect(aboutBlock(t.app.see())).toHaveLength(1);
    const reads = t.w.friendReads();
    await t.answer();
    expect(aboutBlock(t.app.see())).toEqual([]);
    expect(t.w.friendReads()).toBeGreaterThan(reads);
  });
});

describe("the rest of the rule, with real React", () => {
  test("pressing Block twice in the chat: the first failure, then the second one works: the chat closes, nothing is left", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await app.press("Block");
    await w.fail(0);
    await w.succeed(1);
    expect(aboutBlock(app.see())).toEqual([]);
    expect(app.see()).not.toContain("Send");
  });

  test("box: Try again twice sends one equal request; it fails: the box stays and can be pressed again", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await sendReport(app);
    await app.press("Back");
    await w.fail(0);
    await app.press("Try again");
    await app.press("Try again").catch(() => undefined);
    expect(w.sent.map((item) => JSON.stringify(item.input))).toEqual([JSON.stringify(w.sent[0]!.input), JSON.stringify(w.sent[0]!.input)]);
    await w.fail(1);
    expect(aboutReport(app.see())).toHaveLength(1);
    await app.press("Try again");
    await w.succeed(2);
    expect(aboutReport(app.see())).toEqual([]);
  });

  test("the box does not come back after Close, also not when screens change or are built again", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await app.press("Back");
    await w.fail(0);
    await app.press("Close");
    await app.press("Sam");
    await app.press("Back");
    await app.close();
    expect(aboutBlock((await w.open()).see())).toEqual([]);
  });

  test("a report fails on a ringing call, Decline, Close: read; without Close, a new screen: the box", async () => {
    const w = world();
    const app = await w.open();
    await w.ring();
    await sendReport(app);
    await w.fail(0);
    await app.press("Decline");
    expect(app.see().filter((line) => /reach/.test(line))).toHaveLength(1);
    await app.close();
    const again = await w.open();
    expect(aboutReport(again.see())).toHaveLength(1);
  });

  test("644 closing a call does not read what the chat beneath it says (green; the author's tests do not hold it)", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await w.ring();
    await w.fail(0);
    await app.press("Decline");
    await app.press("Close");
    await app.close();
    expect(aboutBlock((await w.open()).see())).toHaveLength(1);
  });

  test("no id anywhere, and nothing after the scope has closed", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Block");
    await sendReport(app);
    await app.press("Back");
    await w.fail(0);
    await w.fail(1);
    expect(app.see().join(" ")).not.toMatch(/acct_|frnd_/);
    await act(async () => w.scope.close());
    expect([...aboutBlock(app.see()), ...aboutReport(app.see())]).toEqual([]);
  });
});
