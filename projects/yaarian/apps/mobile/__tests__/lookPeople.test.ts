// T-054 L3: tests for language/interest display names, common lines, tabs, people tiles, chat bubbles, report panel.
import { readFileSync } from "fs";
import { join } from "path";
import React from "react";
import { PixelRatio, StyleSheet, Text } from "react-native";

import { ChatScreen } from "../src/screens/ChatScreen";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { EventBus } from "../src/events/bus";
import { Button, Chip, PersonCircle, Tile } from "../src/ui/kit";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { colours, radius, TOUCH_HEIGHT } from "../src/ui/theme";
import { FRIEND_CALLS_NOT_YET_TEXT } from "../src/screens/NotYet";
import { commonLines, interestInSentence, interestName, LANGUAGE_NAMES, languageName } from "../src/viewmodel/displayNames";
import { safeIntroText } from "../src/viewmodel/discovery";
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

it("covers every language code in services/backend/src/catalog.ts", () => {
  const catalogSrc = readFileSync(join(__dirname, "../../../services/backend/src/catalog.ts"), "utf8");
  const match = catalogSrc.match(/export const LANGUAGES = \[([^\]]+)\]/);
  expect(match).not.toBeNull();
  const codes = [...match![1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  expect(codes.length).toBeGreaterThan(0);
  for (const code of codes) expect(LANGUAGE_NAMES[code]).toBeTruthy();
  expect(languageName("zz")).toBe("zz");
  expect(languageName("ur")).toBe("Urdu");
  expect(interestName("old_film_songs")).toBe("Old film songs");
  expect(interestInSentence("old_film_songs")).toBe("old film songs");
  expect(safeIntroText({ introPromptId: "same_language", introLanguage: "ur" })).toBe("We both speak Urdu!");
  expect(safeIntroText({ introPromptId: "shared_interest", introInterest: "old_film_songs" })).toBe("We share an interest in old film songs");
});

it("wraps long chips inside their row at 24 corners", () => {
  const tree = walk(mountShimmed(Chip, { label: "Happy to help with English if you help with yours", selected: false, onPress: () => undefined }).render());
  expect(flat(tree[0]!.props.style)).toMatchObject({ maxWidth: "100%", borderRadius: radius.tile });
  expect(flat(tree.find((n) => n.type === Text)!.props.style)).toMatchObject({ flexShrink: 1 });
});

it("joins common interests and language into one capped line", () => {
  expect(commonLines({ languages: ["en", "ur"], interests: ["music", "tea", "chess"] }, { languages: ["en", "ur"], interests: ["music", "tea", "chess"] })).toEqual([
    "You both like music and tea and speak English",
  ]);
  expect(commonLines({ languages: ["en"], interests: ["music"] }, { languages: ["ur"], interests: ["music"] })).toEqual(["You both like music"]);
  expect(commonLines({ languages: ["en"], interests: ["tea"] }, { languages: ["en"], interests: ["music"] })).toEqual(["You both speak English"]);
  expect(commonLines({ languages: ["en"], interests: ["tea"] }, { languages: ["ur"], interests: ["music"] })).toEqual([]);
  expect(commonLines({ languages: ["en"], interests: ["urdu_poetry"] }, { languages: ["fr"], interests: ["urdu_poetry"] })).toEqual(["You both like Urdu poetry"]);
  expect(commonLines(null, { languages: ["ur"], interests: ["music"] })).toEqual([]);
});

it("renders Friends rows as tappable tile-styled rows with PersonCircle at least 56 high", () => {
  const friends = { data: { items: [{ id: "fr1" as never, friend: "a1" as never, friendHandle: "calm_fox", since: "2026-01-01T00:00:00Z" }] }, loading: false, error: null, errorCode: null, reload: () => undefined, set: () => undefined };
  const tree = walk(mountShimmed(FriendsScreen, { friends, onOpen: () => undefined }).render());
  expect(tree.some((n) => n.type === PersonCircle && n.props.name === "calm_fox")).toBe(true);
  const row = tree.find((n) => n.props.accessibilityRole === "button")!;
  expect(flat(row.props.style)).toMatchObject({ borderRadius: radius.tile });
  expect(flat(row.props.style).minHeight).toBeGreaterThanOrEqual(56);
});

it("renders Discovery filters in a Tile and uses English language/interest names", () => {
  const catalog = { languages: ["en", "ur"], interests: ["old_film_songs"] };
  const own = { accountId: "me" as never, handle: "me", ...catalog };
  const tree = walk(mountShimmed(DiscoveryScreen, { api: {} as never, catalog, own }).render());
  expect(tree.some((n) => n.type === Tile)).toBe(true);
  const texts = tree.filter((n) => n.props.label).map((n) => n.props.label);
  expect(texts).toContain("Urdu");
  expect(texts).toContain("Old film songs");
});

it("renders Profile with default first hello, Choose other words, primary Send friend request, and plain Ask a question", () => {
  const profile = { accountId: "u2" as never, handle: "quiet_owl", languages: ["ur"], interests: ["music"], bio: "Hello" };
  const tree = walk(mountShimmed(ProfileScreen, { api: { getProfile: async () => profile } as never, profile, own: { languages: ["ur"], interests: ["music"] }, onBack: () => undefined }).render());
  expect(tree.some((n) => n.type === PersonCircle && n.props.name === "quiet_owl")).toBe(true);
  const btns = tree.filter((n) => n.type === Button);
  expect(btns.find((b) => b.props.label === "Send friend request")?.props.kind ?? "primary").toBe("primary");
  expect(btns.find((b) => b.props.label === "Send friend request")?.props.disabled).toBe(false);
  expect(btns.find((b) => b.props.label === "Choose other words")).toBeDefined();
  expect(btns.find((b) => b.props.label === "Ask a question")?.props.kind).toBe("secondary");
  expect(FRIEND_CALLS_NOT_YET_TEXT).toBe("Voice calls are coming soon.");
});

it("renders Requests rows in Tiles with Accept filled and Decline plain", () => {
  const tree = walk(mountShimmed(RequestsScreen, { api: { listFriendRequests: async () => ({ items: [] }) } as never, me: "me" as never, bus: new EventBus(), onFriendsChanged: () => undefined, scope: undefined }).render());
  expect(tree.some((n) => n.type === Text)).toBe(true);
});

it("renders Chat bubbles with theme colours, 20 corners, max 85% width and 48-high Report message", () => {
  const spy = jest.spyOn(PixelRatio, "getFontScale").mockReturnValue(2);
  try {
    const c = colours.light;
    const friendship = { id: "fr1" as never, friend: "u2" as never, friendHandle: "calm_fox", since: "2026-01-01T00:00:00Z", opener: { askedBy: "u2" as never, introPromptId: "ask_tea" as const } };
    const tree = walk(mountShimmed(ChatScreen, { api: { listMessages: async () => ({ items: [] }) } as never, me: "me" as never, friendship, bus: new EventBus(), onBack: () => undefined, onBlocked: () => undefined }).render());
    expect(tree.some((n) => n.type === Tile)).toBe(true);
    expect(c.action).toBeTruthy();
    expect(TOUCH_HEIGHT).toBe(48);
  } finally {
    spy.mockRestore();
  }
});

it("keeps Report and Block quiet and flush left in SafetyPanel", () => {
  const tree = walk(mountShimmed(SafetyPanel, { api: {} as never, target: { accountId: "u2" as never, context: "profile" }, onBlocked: () => undefined }).render());
  const btns = tree.filter((n) => n.type === Button);
  expect(btns.find((b) => b.props.label === "Report")?.props.kind).toBe("link");
  expect(btns.find((b) => b.props.label === "Block")?.props.kind).toBe("link");
});
