/**
 * T-033 S3e, second review at 70003b7f: the whole signed-in app with REAL React (package test-renderer, already installed),
 * so effects, clean-ups, subscriptions and re-renders are the real ones. Prints what the person reads.
 */
import * as React from "react";
import { act } from "react";

import { ApiError } from "@app/src/api/errors";
import { EventBus } from "@app/src/events/bus";
import { SignedInApp } from "@app/src/SignedInApp";
import { SessionScope } from "@app/src/sync/sessionScope";
import { incoming, ringing, FakeClock } from "@app/test-support/callFakes";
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
  };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const element = () =>
    React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never });
  const open = async () => {
    const root = createRoot();
    await act(async () => root.render(element()));
    const see = () => lines(root.container);
    const press = async (label: string) => {
      const target = all(root.container).filter((n) => n.props.accessibilityRole === "button" && text(n) === label).at(-1);
      if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
      await act(async () => {
        const props = target.props as { onPress?: () => void; onClick?: (e: unknown) => void };
        if (props.onPress !== undefined) props.onPress();
        else props.onClick?.({ stopPropagation: () => undefined });
      });
    };
    return { see, press, close: async () => act(async () => root.unmount()), root };
  };
  const fail = async (index: number, error = new ApiError("network", 0)) => act(async () => sent[index]!.reply.reject(error));
  const succeed = async (index: number) => act(async () => sent[index]!.reply.resolve());
  const publish = async (event: unknown) => act(async () => scope.bus.publish(event as never));
  return { scope, sent, open, fail, succeed, publish };
}

const say = (title: string, seen: readonly string[]) => process.stdout.write(`\n[${title}]\n   ${seen.join("\n   ")}\n`);
const about = (seen: readonly string[]) => seen.filter((line) => /block|report about|Try again|Close|more/i.test(line));

test("chat: block, go back, it fails: the box appears by itself on the friends screen; Try again removes it", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.press("Block");
  await app.press("Back");
  expect(about(app.see())).toEqual([]);
  await w.fail(0);
  say("friends screen after the failure", app.see());
  expect(app.see().join("\n")).toContain("know if Sam is blocked");
  await app.press("Try again");
  await w.succeed(1);
  expect(w.sent.map((s) => s.input)).toEqual([{ accountId: FRIEND }, { accountId: FRIEND }]);
  expect(about(app.see())).toEqual([]);
});

test("chat: the whole screen is taken down and built again before it fails", async () => {
  const w = world();
  const first = await w.open();
  await first.press("Sam");
  await first.press("Block");
  await first.close();
  const second = await w.open();
  await w.fail(0);
  expect(about(second.see()).join("\n")).toContain("know if Sam is blocked");
});

test("582 RED ring from Sam: Block, the screen is taken down and built again, it fails", async () => {
  const w = world();
  const first = await w.open();
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  await w.publish(ringing({ ...incoming(new FakeClock()), createdAt: at(0), ringExpiresAt: at(60_000) } as never));
  say("ring", first.see());
  await first.press("Block");
  await first.close();
  const second = await w.open();
  await w.fail(0);
  say("582: after the rebuild and the failure", second.see());
  expect(about(second.see()).join("\n")).toMatch(/block/i);
});

test("586 a block of Sam that succeeds late, while the chat with Kim is open", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.press("Block");
  await app.press("Back");
  await app.press("Kim");
  const before = app.see();
  await w.succeed(0);
  say("586: before", before);
  say("586: after Sam's block succeeded", app.see());
  expect(app.see()).toContain("Send");
});

test("581 RED the block worked (block.applied came), its answer was 503", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.press("Block");
  await app.press("Back");
  await w.publish({ v: 1, eventId: "evt_AAAAAAAAAAAAAAAAAAAAAA", at: "2026-12-23T12:00:00.000Z", type: "block.applied", accountId: FRIEND });
  await w.fail(0, new ApiError("internal", 503));
  say("581: what the person reads", app.see());
  expect(app.see().join("\n")).not.toMatch(/Couldn't block/);
});
