import * as React from "react";

import { ChatScreen } from "../src/screens/ChatScreen";
import { FRIENDSHIP, ME, makeMessage } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { useLoaderData } from "../test-support/uiHarness";
import { deferred } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => (jest.requireActual("../test-support/uiHarness") as typeof import("../test-support/uiHarness")).currentLoader(),
  messageFor: () => "failed",
}));

function findElement(node: unknown, match: (props: Record<string, unknown>) => boolean): React.ReactElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, match);
      if (found !== null) return found;
    }
    return null;
  }
  if (!React.isValidElement(node)) return null;
  const props = node.props as Record<string, unknown>;
  return match(props) ? node : findElement(props.children, match);
}
const later = () => new Promise((resolve) => setImmediate(resolve));

function mountChat(sendMessage: jest.Mock) {
  useLoaderData([]);
  const bus = { subscribe: () => () => undefined };
  const props = { api: { sendMessage }, me: ME, friendship: { id: FRIENDSHIP, friend: "acct_BBBBBBBBBBBBBBBBBBBBBB", friendHandle: "chai_lover" }, bus, onBack: jest.fn(), onBlocked: jest.fn() };
  const screen = mountShimmed(ChatScreen, props as unknown as Parameters<typeof ChatScreen>[0]);
  const field = () => findElement(screen.render(), (p) => p.label === "Message")!.props as { value: string; onChangeText: (text: string) => void };
  const send = () => (findElement(screen.render(), (p) => p.label === "Send")!.props as { onPress: () => void }).onPress();
  return { field, send };
}

describe("chat draft", () => {
  it("a successful send does not clear a newer draft typed while it was sending", async () => {
    const reply = deferred<ReturnType<typeof makeMessage>>();
    const chat = mountChat(jest.fn(() => reply.promise));
    chat.field().onChangeText("hello");
    chat.send();
    chat.field().onChangeText("hello again, still typing"); // typed while the first message is in flight
    reply.resolve(makeMessage("1", "2026-12-18T10:00:00.000Z"));
    await later();
    expect(chat.field().value).toBe("hello again, still typing");
  });

  it("a successful send clears the box when nothing newer was typed", async () => {
    const chat = mountChat(jest.fn(async () => makeMessage("1", "2026-12-18T10:00:00.000Z")));
    chat.field().onChangeText("hello");
    chat.send();
    await later();
    expect(chat.field().value).toBe("");
  });

  it("a failed send keeps the draft", async () => {
    const chat = mountChat(jest.fn(async () => Promise.reject(new Error("offline"))));
    chat.field().onChangeText("hello");
    chat.send();
    await later();
    expect(chat.field().value).toBe("hello");
  });
});
