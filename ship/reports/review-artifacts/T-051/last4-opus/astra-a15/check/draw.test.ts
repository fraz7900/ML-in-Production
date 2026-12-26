// Review only: the screens with people, drawn with the real React with the server's whole list, long and right-to-left
// words, light and dark, at 390/360/320 wide and at one and two times the letter size. Also: contrast of each pair.
import { mount, press, flat, startApp, type Drawn, type Reach } from "./hands";
import * as React from "react";
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { useColorScheme } from "react-native";
import { book, shot, type Phone } from "./shot";
import { colours } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/ui/theme";
import { EventBus } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/events/bus";
import { ChatScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/screens/ChatScreen";
import { DiscoveryScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/screens/DiscoveryScreen";
import { ProfileScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/screens/ProfileScreen";
import { RequestsScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/screens/RequestsScreen";
import { FriendsScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/screens/FriendsScreen";
import { ApiError } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/api/errors";

const OUT = join(__dirname, "pages");
const INTERESTS = ["cricket", "urdu-poetry", "chess", "cycling", "cooking", "gardening", "music", "reading"];
const LANGUAGES = ["en", "ur", "pa", "ar", "es", "fr", "hi", "bn"];
const URDU = "میں کراچی سے ہوں، چائے اور پرانے گانے پسند ہیں۔ Karachi 2026!";
const ME = "acct_AAAAAAAAAAAAAAAAAAAAAA" as never;
const YOU = "acct_FFFFFFFFFFFFFFFFFFFFFF" as never;
const card = { accountId: YOU, handle: "wwwwwwwwwwwwwwwwwwww", languages: LANGUAGES.slice(0, 5), interests: INTERESTS, bio: "Mornings with tea, evenings with old songs, and between them a garden that never does what I would like it to do. Say hello and tell me about your street." };
const rtl = { ...card, accountId: "acct_GGGGGGGGGGGGGGGGGGGGGG" as never, handle: "calm_fox", bio: URDU, languages: ["ur"], interests: ["urdu-poetry"] };
const request = (id: string, more: object) => ({ id: `freq_${id.repeat(22)}`, from: YOU, to: ME, introPromptId: "hi_connect", status: "pending", createdAt: "2026-12-24T10:00:00.000Z", expiresAt: "2027-01-20T10:00:00.000Z", ...more });
const message = (id: string, from: unknown, text: string) => ({ id: `msg_${id.repeat(22)}`, friendshipId: "fr", from, text, sentAt: `2026-12-24T1${id.charCodeAt(0) % 10}:00:00.000Z` });
let fail = false;
const api = {
  getProfile: async () => card,
  discover: async () => ({ items: [card, rtl], nextCursor: "next" }),
  sendFriendRequest: async () => {
    if (fail) throw new ApiError("internal", 500);
  },
  listFriendRequests: async () => ({ items: [request("A", {}), request("B", { introPromptId: "ask_word" }), request("C", { introPromptId: "language_exchange", introLanguage: "pa" }), request("D", { from: ME, to: YOU, introPromptId: "interest_tips", introInterest: "urdu-poetry" })] }),
  listMessages: async () => ({ items: [message("A", YOU, "Hello"), message("B", YOU, URDU), message("C", ME, "Yes, and then we walked all the way down to the sea, which I had not seen for years."), message("D", ME, "ہاں"), message("E", YOU, "https_very_long_word_without_any_space_in_it_at_all_really_none")] }),
  sendMessage: async () => {
    throw new ApiError("internal", 500);
  },
  report: async () => undefined,
} as never;
const friendship = { id: "fr", friend: YOU, friendHandle: card.handle, since: "2026-12-01T10:00:00.000Z", opener: { askedBy: YOU, introPromptId: "ask_saying" } } as never;
const none = () => undefined;

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** Each pair of letters and the ground that really lies beneath them. */
const pairs = (drawn: readonly Drawn[], page: string, into: Map<string, string>) => {
  const grounds: { depth: number; ground: string }[] = [];
  for (const { type, props, words, depth = 0 } of drawn) {
    while (grounds.length > 0 && grounds.at(-1)!.depth >= depth) grounds.pop();
    if (typeof type !== "string") continue;
    const style = flat(props.style);
    const own = style.backgroundColor as string | undefined;
    if (own !== undefined && own !== "transparent") grounds.push({ depth, ground: own });
    if (/Text(Input)?$/.test(type) && words + String(props.value ?? "") !== "") {
      const ground = grounds.at(-1)?.ground ?? page;
      into.set(`${String(style.color)} on ${ground}`, `${words || String(props.value)}`.slice(0, 30));
      if (style.opacity !== undefined) into.set(`OPACITY ${String(style.opacity)}`, words.slice(0, 30));
    }
  }
};

for (const scheme of ["light", "dark"] as const) {
  it(`draws in ${scheme}`, async () => {
    jest.useFakeTimers();
    (useColorScheme as jest.Mock).mockReturnValue(scheme);
    const c = colours[scheme];
    const views: [string, Drawn[]][] = [];
    const seen = new Map<string, string>();
    const keep = (name: string, app: Reach) => {
      const drawn = app.drawn(true);
      views.push([name, drawn]);
      pairs(drawn, c.page, seen);
    };
    const open = async (element: React.ReactElement) => {
      const app = mount(element);
      await app.pass();
      return app;
    };
    const el = React.createElement as (...args: unknown[]) => React.ReactElement;

    const search = await open(el(DiscoveryScreen, { api, catalog: { interests: INTERESTS, languages: LANGUAGES }, own: card }));
    keep("search-empty", search);
    await press(search, "Urdu poetry");
    await press(search, "Browse");
    keep("search", search);
    search.unmount();

    const profile = await open(el(ProfileScreen, { api, profile: card, own: card, onBack: none }));
    keep("profile", profile);
    await press(profile, "Choose other words");
    keep("profile-words", profile);
    await press(profile, "Choose other words");
    await press(profile, "Ask a question");
    await press(profile, "Which saying did you hear most when you grew up?");
    fail = true;
    await press(profile, "Send this question");
    keep("profile-question", profile);
    await press(profile, "Report");
    keep("profile-report", profile);
    profile.unmount();
    const other = await open(el(ProfileScreen, { api, profile: rtl, own: null, onBack: none }));
    keep("profile-rtl", other);
    other.unmount();

    const requests = await open(el(RequestsScreen, { api, me: ME, bus: new EventBus(), onFriendsChanged: none, scope: undefined }));
    keep("requests", requests);
    requests.unmount();
    const friends = await open(el(FriendsScreen, { friends: { data: { items: [friendship] }, loading: false, error: null, errorCode: null, reload: none, set: none }, onOpen: none }));
    keep("friends", friends);
    friends.unmount();

    const chat = await open(el(ChatScreen, { api, me: ME, friendship, bus: new EventBus(), onBack: none, onBlocked: none }));
    const field = () => chat.drawn().find((one) => typeof one.type === "string" && one.props.accessibilityLabel === "Message")!;
    field().props.onChangeText?.("One line\n".repeat(12));
    await chat.pass();
    keep("chat-long-draft", chat);
    field().props.onChangeText?.("hi");
    await chat.pass();
    await press(chat, "Send");
    keep("chat", chat);
    await press(chat, "Report message");
    keep("chat-report-message", chat);
    expect(chat.problems).toEqual([]);
    chat.unmount();

    const app = startApp();
    await app.pass();
    await app.online();
    keep("app-friends", app);
    await press(app, "Settings");
    keep("app-settings", app);
    await press(app, "Sign out on this phone");
    keep("app-signout", app);
    app.unmount();

    mkdirSync(OUT, { recursive: true });
    for (const [width, scale] of [[390, 1], [360, 1], [320, 1], [360, 2], [320, 2]] as const) {
      const phones: Phone[] = views.map(([name, drawn]) => ({ name: `${name}@${width}x${scale}`, html: shot(drawn, scale), width, page: c.page, text: c.text }));
      writeFileSync(join(OUT, `${scheme}-${width}-${scale}.html`), book(phones));
      writeFileSync(join(OUT, `rest-${scheme}-${width}-${scale}.html`), book(phones.filter(({ name }) => /^(chat|app|friends)/.test(name))));
    }
    const table = [...seen].map(([pair, words]) => {
      const [a, b] = pair.split(" on ");
      return pair.startsWith("OPACITY") || !a!.startsWith("#") ? `?? ${pair} ${words}` : `${ratio(a!, b!).toFixed(2)} ${pair}  "${words}"`;
    });
    writeFileSync(join(OUT, `contrast-${scheme}.txt`), table.sort().join("\n"));
    jest.useRealTimers();
  });
}
