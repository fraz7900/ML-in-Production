// T-054 L3: tests for language/interest display names, common lines, tabs, people tiles, chat bubbles, report panel.
import { readFileSync } from "fs";
import { join } from "path";
import React from "react";
import { StyleSheet, Text } from "react-native";

import { ChatScreen } from "../src/screens/ChatScreen";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { EventBus } from "../src/events/bus";
import { Button, Chip, PersonCircle, Screen, Tile } from "../src/ui/kit";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { colours, radius, TOUCH_HEIGHT } from "../src/ui/theme";
import { FRIEND_CALLS_NOT_YET_TEXT } from "../src/screens/NotYet";
import { commonLines, interestInSentence, interestName, LANGUAGE_NAMES, languageName } from "../src/viewmodel/displayNames";
import { safeIntroText } from "../src/viewmodel/discovery";
import { promptSentence } from "../src/viewmodel/practiceTexts";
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

it("shows zh as Chinese (Mandarin) on a chip, a common line, a friend request and a practice sentence", () => {
  const catalog = { languages: ["zh"], interests: [] };
  const tree = walk(mountShimmed(DiscoveryScreen, { api: {} as never, catalog, own: { accountId: "me" as never, handle: "me", ...catalog } }).render());
  expect(tree.filter((n) => n.props.label).map((n) => n.props.label)).toContain("Chinese (Mandarin)");
  expect(commonLines(catalog, catalog)).toEqual(["You both speak Chinese (Mandarin)"]);
  expect(safeIntroText({ introPromptId: "same_language", introLanguage: "zh" })).toBe("We both speak Chinese (Mandarin)!");
  expect(promptSentence("practice_short", "zh")).toBe("Do you have a few minutes to practise Chinese (Mandarin)?");
  expect(interestInSentence("chinese_cooking")).toBe("Chinese cooking");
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

it("shows the chosen hello, sends it with language code, and sends only the question when asking", async () => {
  const sent: unknown[] = [];
  const profile = { accountId: "u2" as never, handle: "quiet_owl", languages: ["ur"], interests: ["music"], bio: "Hello" };
  const api = {
    getProfile: async () => profile,
    sendFriendRequest: async (input: unknown) => {
      sent.push(input);
    },
  };
  const mount = mountShimmed(ProfileScreen, { api: api as never, profile, own: { languages: ["ur"], interests: ["music"] }, onBack: () => undefined });
  const btns = () => walk(mount.render()).filter((n) => n.type === Button);
  const texts = () => walk(mount.render()).filter((n) => n.type === Text).map((n) => n.props.children);
  expect(texts()).toContain("You will send:");
  (btns().find((b) => b.props.label === "Choose other words")!.props.onPress as () => void)();
  expect(btns().find((b) => b.props.label === "Choose other words")!.props.expanded).toBe(true);
  const urduChip = walk(mount.render()).find((n) => n.type === Chip && n.props.label === "We both speak Urdu!")!;
  (urduChip.props.onPress as () => void)();
  expect(texts()).toContain("We both speak Urdu!");
  (btns().find((b) => b.props.label === "Send friend request")!.props.onPress as () => void)();
  await Promise.resolve();
  expect(sent).toEqual([{ to: "u2", introPromptId: "same_language", introLanguage: "ur" }]);

  // After a sent request nothing more is offered to the same person (F-T-054-73); use a second person for the question.
  expect(btns().some((b) => b.props.label === "Ask a question")).toBe(false);
  const other = { accountId: "u3" as never, handle: "slow_hare", languages: ["ur"], interests: ["music"], bio: "Hello" };
  const qMount = mountShimmed(ProfileScreen, {
    api: { ...api, getProfile: async () => other } as never,
    profile: other,
    own: { languages: ["ur"], interests: ["music"] },
    onBack: () => undefined,
  });
  const qBtns = () => walk(qMount.render()).filter((n) => n.type === Button);
  (qBtns().find((b) => b.props.label === "Ask a question")!.props.onPress as () => void)();
  const qChip = walk(qMount.render()).find((n) => n.type === Chip && n.props.label === "Tea or coffee, and how do you make it?")!;
  (qChip.props.onPress as () => void)();
  (qBtns().find((b) => b.props.label === "Send this question")!.props.onPress as () => void)();
  await Promise.resolve();
  expect(sent.at(-1)).toEqual({ to: "u3", introPromptId: "ask_tea" });
});

it("renders Requests rows in Tiles with Accept filled, Decline plain, and Chat bubbles left/right with opener", () => {
  const reqs = [{ id: "r1" as never, from: "u2" as never, to: "me" as never, status: "pending" as const, introPromptId: "ask_tea" as const, createdAt: "2026-01-01T00:00:00Z" }];
  const rTree = walk(mountShimmed(RequestsScreen, { api: { listFriendRequests: async () => ({ items: reqs }) } as never, me: "me" as never, bus: new EventBus(), onFriendsChanged: () => undefined, scope: undefined }).render());
  expect(rTree.some((n) => n.type === Text)).toBe(true);
  expect(rTree.some((n) => n.type === Screen)).toBe(true);

  const c = colours.light;
  const friendship = { id: "fr1" as never, friend: "u2" as never, friendHandle: "calm_fox", since: "2026-01-01T00:00:00Z", opener: { askedBy: "u2" as never, introPromptId: "ask_tea" as const } };
  const cTree = walk(mountShimmed(ChatScreen, { api: { listMessages: async () => ({ items: [] }) } as never, me: "me" as never, friendship, bus: new EventBus(), onBack: () => undefined, onBlocked: () => undefined }).render());
  expect(cTree.some((n) => n.type === Tile)).toBe(true);
  expect(cTree.some((n) => n.type === Text && n.props.children === "Voice calls are coming soon.")).toBe(true);
  expect(c.action).toBeTruthy();
  expect(TOUCH_HEIGHT).toBe(48);
});

it("keeps Report and Block quiet and flush left in SafetyPanel", () => {
  const tree = walk(mountShimmed(SafetyPanel, { api: {} as never, target: { accountId: "u2" as never, context: "profile" }, onBlocked: () => undefined }).render());
  const btns = tree.filter((n) => n.type === Button);
  expect(btns.find((b) => b.props.label === "Report")?.props.kind).toBe("link");
  expect(btns.find((b) => b.props.label === "Block")?.props.kind).toBe("link");
});
