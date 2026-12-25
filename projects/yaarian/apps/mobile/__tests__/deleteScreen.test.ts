/** T-052 E9b: "Delete your account?" and what closes it. */
import * as React from "react";
import { AccessibilityInfo, BackHandler, Platform } from "react-native";

import { DeleteScreen, type DeleteScreenProps } from "../src/screens/DeleteScreen";
import { Button, Notice, Screen } from "../src/ui/kit";
import { CALL_TAP_GUARD_MS } from "../src/ui/useCallArrival";
import * as words from "../src/viewmodel/deletionTexts";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);

interface Props {
  children?: unknown;
  label?: string;
  text?: string | null;
  title?: string;
  live?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
}
function elements(node: unknown): { type: unknown; props: Props }[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, props }, ...elements(props.children)];
}
const buttons = (tree: unknown) => elements(tree).filter(({ type }) => type === Button).map(({ props }) => props);
const texts = (tree: unknown) => elements(tree).filter(({ type, props }) => type === Notice && props.text !== null).map(({ props }) => props.text);

let said: jest.SpyInstance;
let back: (() => boolean)[] = [];
beforeEach(() => {
  back = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, handler: () => boolean) => {
    back.push(handler);
    return { remove: () => void (back = back.filter((item) => item !== handler)) };
  }) as never);
  jest.replaceProperty(Platform, "OS", "ios");
  said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear();
});
afterEach(() => jest.restoreAllMocks());

/** A call controller's part that the screen reads. */
function fakeCalls(up = false) {
  let shown = { phase: up ? "ringing" : "idle", overlay: up, gen: up ? 1 : 0 };
  const listeners = new Set<() => void>();
  return {
    listeners,
    controller: { snapshot: () => shown, subscribe: (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener)) },
    ring: () => {
      shown = { phase: "ringing", overlay: true, gen: shown.gen + 1 };
      for (const listener of listeners) listener();
    },
  };
}

function screen(options: Partial<DeleteScreenProps> = {}) {
  const clock = { ms: 1_000_000 };
  const props = { calls: null, deletion: null, onKeep: jest.fn(), onDelete: jest.fn(), now: () => clock.ms, ...options } as DeleteScreenProps;
  const mount = mountShimmed(DeleteScreen, props);
  const tree = () => mount.render();
  tree();
  const press = (label: string) => buttons(tree()).find((found) => found.label === label)!.onPress!();
  return { clock, props, mount, tree, press };
}

describe("the screen", () => {
  it("has the title, each sentence as an element of its own, and what keeps the account first", () => {
    const t = screen();
    expect(t.tree()).toMatchObject({ type: Screen, props: { title: words.DELETE_TITLE } });
    expect(texts(t.tree())).toEqual([...words.DELETE_SENTENCES]);
    expect(buttons(t.tree()).map(({ label }) => label)).toEqual([words.KEEP_ACCOUNT, words.DELETE_FOR_GOOD]);
  });

  it("is heard: said once on iOS, and on Android the words come into live lines that were there", () => {
    const mount = mountShimmed(DeleteScreen, { calls: null, deletion: null, onKeep: jest.fn(), onDelete: jest.fn() } as DeleteScreenProps);
    const lines = (tree: unknown) => elements(tree).filter(({ type, props }) => type === Notice && props.live === true).map(({ props }) => props.text);
    expect(lines(mount.render()).filter((text) => text !== null)).toEqual([]);
    expect(lines(mount.render())).toEqual(expect.arrayContaining([...words.DELETE_SENTENCES]));
    mount.render();
    expect(said.mock.calls.map(([text]) => text)).toEqual([words.DELETE_SENTENCES.join("\n")]);
  });

  it("`Delete for good` takes no tap for half a second; `Keep my account` takes one at once", () => {
    const t = screen();
    t.press(words.KEEP_ACCOUNT);
    expect(t.props.onKeep).toHaveBeenCalledTimes(1);
    t.clock.ms += CALL_TAP_GUARD_MS - 1;
    t.press(words.DELETE_FOR_GOOD);
    expect(t.props.onDelete).not.toHaveBeenCalled();
    t.clock.ms += 1;
    t.press(words.DELETE_FOR_GOOD);
    expect(t.props.onDelete).toHaveBeenCalledTimes(1);
  });

  it("a clock set back leaves nothing dead", () => {
    const t = screen();
    t.clock.ms -= 60_000;
    t.press(words.DELETE_FOR_GOOD);
    expect(t.props.onDelete).toHaveBeenCalledTimes(1);
  });

  it("the back button keeps the account", () => {
    const t = screen();
    expect(back.map((handler) => handler())).toEqual([true]);
    expect([t.props.onKeep, t.props.onDelete].map((fn) => (fn as jest.Mock).mock.calls.length)).toEqual([1, 0]);
    t.mount.unmount();
    expect(back).toEqual([]);
  });

  it("while it waits it says so, takes no tap, and the back button does nothing", () => {
    const t = screen({ deletion: "sending" });
    expect(texts(t.tree())).toContain(words.DELETING_TEXT);
    expect(buttons(t.tree()).map(({ label, disabled, busy }) => [label, disabled, busy === true])).toEqual([
      [words.KEEP_ACCOUNT, true, false],
      [words.DELETE_FOR_GOOD, true, true],
    ]);
    expect(back.map((handler) => handler())).toEqual([true]);
    expect(t.props.onKeep).not.toHaveBeenCalled();
  });

  it("after no answer it says that nobody knows, and both buttons work", () => {
    const t = screen({ deletion: "unknown" });
    expect(texts(t.tree())).toContain(words.DELETE_UNKNOWN_TEXT);
    expect(buttons(t.tree()).map(({ disabled }) => disabled === true)).toEqual([false, false]);
    expect(said.mock.calls.map(([text]) => text)).toContain(words.DELETE_UNKNOWN_TEXT);
  });

  it("a call that comes in, or was there already, closes it, keeping what was said", () => {
    const calls = fakeCalls();
    const onCall = jest.fn();
    const t = screen({ calls: calls.controller as never, onCall });
    expect(onCall).not.toHaveBeenCalled();
    calls.ring();
    expect([onCall.mock.calls.length, (t.props.onKeep as jest.Mock).mock.calls.length]).toEqual([1, 0]);
    t.mount.unmount();
    expect(calls.listeners.size).toBe(0);

    const early = jest.fn();
    screen({ calls: fakeCalls(true).controller as never, onCall: early });
    expect(early).toHaveBeenCalledTimes(1);
  });

  it("while it waits a call closes nothing", () => {
    const calls = fakeCalls();
    const onCall = jest.fn();
    screen({ calls: calls.controller as never, onCall, deletion: "sending" });
    calls.ring();
    expect(onCall).not.toHaveBeenCalled();
  });
});
