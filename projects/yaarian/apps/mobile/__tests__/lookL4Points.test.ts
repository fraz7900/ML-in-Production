// T-054 L4: red tests for F-T-054-33 (Profile filled button), F-T-054-34 (Chat composer maxHeight), F-T-054-35 (whole-tile tap).
import React from "react";
import { PixelRatio, Pressable, StyleSheet, Text, TextInput } from "react-native";

import { EventBus } from "../src/events/bus";
import { ChatScreen } from "../src/screens/ChatScreen";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { Button, Field, Tile } from "../src/ui/kit";
import { colours, radius, space } from "../src/ui/theme";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);

interface Node { type: unknown; props: Record<string, unknown> }
function walk(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  return [{ type: node.type, props }, ...walk(props.children)];
}
const flat = (style: unknown) => (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;

describe("F-T-054-33: one filled button on Profile matching what stands above", () => {
  it("replaces hello button with 'Send this question' when asking a question", async () => {
    const sent: unknown[] = [];
    const profile = { accountId: "u2" as never, handle: "quiet_owl", languages: ["ur"], interests: ["music"] };
    const api = {
      getProfile: async () => profile,
      sendFriendRequest: async (input: unknown) => {
        sent.push(input);
      },
    };
    const mount = mountShimmed(ProfileScreen, { api: api as never, profile, own: { languages: ["ur"], interests: ["music"] }, onBack: () => undefined });
    const buttons = () => walk(mount.render()).filter((n) => n.type === Button);
    const filled = () => buttons().filter((b) => (b.props.kind ?? "primary") === "primary");

    expect(filled()).toHaveLength(1);
    expect(filled()[0]!.props.label).toBe("Send friend request");

    (buttons().find((b) => b.props.label === "Ask a question")!.props.onPress as () => void)();
    expect(filled()).toHaveLength(1);
    expect(filled()[0]!.props.label).toBe("Send this question");
    expect(filled()[0]!.props.disabled).toBe(true);
    expect(buttons().some((b) => b.props.label === "Send friend request")).toBe(false);

    (buttons().find((b) => b.props.label === "Ask a question")!.props.onPress as () => void)();
    expect(filled()).toHaveLength(1);
    expect(filled()[0]!.props.label).toBe("Send friend request");
  });
});

describe("F-T-054-34: Field forwards height limit for Chat composer", () => {
  it("passes style.maxHeight to TextInput at 1x and 2x font scale", () => {
    const mount = mountShimmed(Field, { label: "Message", value: "a", multiline: true, style: { maxHeight: 120 } });
    const input = walk(mount.render()).find((n) => n.type === TextInput)!;
    expect(flat(input.props.style).maxHeight).toBe(120);
    expect(input.props.textAlignVertical).toBe("top");
    (input.props.onFocus as (e: unknown) => void)({ target: 1 });
    const focusedInput = walk(mount.render()).find((n) => n.type === TextInput)!;
    expect(flat(focusedInput.props.style)).toMatchObject({ borderWidth: 2, borderColor: colours.light.action });

    const spy = jest.spyOn(PixelRatio, "getFontScale").mockReturnValue(2);
    try {
      const friendship = { id: "fr1" as never, friend: "u2" as never, friendHandle: "calm_fox", since: "2026-01-01T00:00:00Z" };
      const chat = mountShimmed(ChatScreen, { api: { listMessages: async () => ({ items: [] }) } as never, me: "me" as never, friendship, bus: new EventBus(), onBack: () => undefined, onBlocked: () => undefined });
      const field = walk(chat.render()).find((n) => n.type === Field && n.props.label === "Message")!;
      expect(flat(field.props.style).maxHeight).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("F-T-054-35: whole Tile of Friend and Discovery card is tappable", () => {
  it("puts tile padding and radius on the Pressable itself, not an outer un-tappable Tile", () => {
    const friends = { data: { items: [{ id: "fr1" as never, friend: "a1" as never, friendHandle: "calm_fox", since: "2026-01-01T00:00:00Z" }] }, loading: false, error: null, errorCode: null, reload: () => undefined, set: () => undefined };
    const fTree = walk(mountShimmed(FriendsScreen, { friends, onOpen: () => undefined }).render());
    expect(fTree.some((n) => n.type === Tile)).toBe(false);
    const fPress = fTree.find((n) => n.type === Pressable && n.props.accessibilityRole === "button")!;
    expect(flat(fPress.props.style)).toMatchObject({ borderRadius: radius.tile, padding: space.medium });

    const catalog = { languages: ["en"], interests: ["music"] };
    const own = { accountId: "me" as never, handle: "me", ...catalog };
    const dTree = walk(mountShimmed(DiscoveryScreen, { api: {} as never, catalog, own }).render());
    // Filters stay in a Tile; the results must not wrap Pressable inside a padded Tile.
    const dTiles = dTree.filter((n) => n.type === Tile);
    expect(dTiles).toHaveLength(1);
    expect(walk(mountShimmed(DiscoveryScreen, { api: {} as never, catalog, own }).render()).some((n) => n.type === Text)).toBe(true);
  });
});
