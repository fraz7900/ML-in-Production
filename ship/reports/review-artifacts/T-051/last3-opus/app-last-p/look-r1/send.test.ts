// Review only: what goes out at "Send friend request" and "Send", with the real React.
import { mount, press, at, off, lines, buttons, flat, type Drawn } from "./hands";
import * as React from "react";
import { INTRO_PROMPTS } from "@yaarian/shared";
import { ProfileScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/screens/ProfileScreen";
import { ApiError } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/api/errors";

const who = { accountId: "acct_FFFFFFFFFFFFFFFFFFFFFF" as never, handle: "quiet_owl", languages: ["ur", "en"], interests: ["music"], bio: "I miss the sea" };
const OWN = { languages: ["en"], interests: ["music"] };
const HELLO = INTRO_PROMPTS.hi_connect.text;
const SONG = INTRO_PROMPTS.ask_song.text;
let sent: Record<string, unknown>[];
let fail: unknown;
let hold: Promise<void> | null;
const api = {
  getProfile: async () => who,
  sendFriendRequest: async (body: Record<string, unknown>) => {
    sent.push(body);
    if (hold !== null) await hold;
    if (fail !== null) throw fail;
  },
} as never;
const screen = (own: typeof OWN | null) => React.createElement(ProfileScreen, { api, profile: who as never, own, onBack: () => undefined });
let app: ReturnType<typeof mount>;
const open = async (own: typeof OWN | null = OWN) => {
  app = mount(screen(own));
  await app.pass();
};
beforeEach(() => {
  jest.useFakeTimers();
  sent = [];
  fail = null;
  hold = null;
});
afterEach(() => {
  expect(app.problems).toEqual([]);
  app.unmount();
  jest.useRealTimers();
});

it("prints the screen as drawn", async () => {
  await open();
  console.info(lines(app).join("\n"));
  await press(app, "Ask a question");
  await press(app, SONG);
  console.info(buttons(app).map((b) => `${b.words} ${off(b) ? "OFF" : ""} ${String(flat(b.props.style).backgroundColor)}`).join("\n"));
});

it("one tap sends the hello that is shown", async () => {
  await open();
  await press(app, "Send friend request");
  expect(sent).toEqual([{ to: who.accountId, introPromptId: "hi_connect" }]);
});

it("QUESTION: with a question picked, the big button does not send something else", async () => {
  await open();
  await press(app, "Ask a question");
  await press(app, SONG);
  const big = at(app, "Send friend request");
  if (!off(big)) await press(app, "Send friend request");
  expect(sent.map((one) => one.introPromptId)).not.toContain("hi_connect");
});

it("the chosen other words go out, shown above, list open or shut", async () => {
  await open();
  await press(app, "Choose other words");
  await press(app, "We both speak English!");
  expect(lines(app).filter((one) => one === "We both speak English!")).toHaveLength(2);
  await press(app, "Choose other words");
  expect(lines(app).filter((one) => one === "We both speak English!")).toHaveLength(1);
  await press(app, "Send friend request");
  expect(sent).toEqual([{ to: who.accountId, introPromptId: "same_language", introLanguage: "en" }]);
});

it("after a failure the same words are still chosen", async () => {
  await open();
  await press(app, "Choose other words");
  await press(app, "We share an interest in music");
  fail = new ApiError("internal", 500);
  await press(app, "Send friend request");
  expect(lines(app)).toContain("We share an interest in music");
  fail = null;
  await press(app, "Send friend request");
  expect(sent.map((one) => one.introPromptId)).toEqual(["shared_interest", "shared_interest"]);
});

it("DOUBLE: two quick taps send one; a tap after the answer sends a second", async () => {
  await open();
  let free: () => void = () => undefined;
  hold = new Promise((done) => (free = done));
  const big = at(app, "Send friend request");
  big.props.onClick?.({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined });
  big.props.onClick?.({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined });
  await app.pass();
  expect(sent).toHaveLength(1);
  free();
  await app.pass();
  console.info("after sent, big button off:", off(at(app, "Send friend request")));
});

it("CHANGED OWN: a language that left the own profile is not sent, and the screen says something can be sent", async () => {
  let give: (own: typeof OWN | null) => void = () => undefined;
  const Holder = () => {
    const [own, setOwn] = React.useState<typeof OWN | null>(OWN);
    give = setOwn;
    return screen(own);
  };
  app = mount(React.createElement(Holder));
  await app.pass();
  await press(app, "Choose other words");
  await press(app, "We both speak English!");
  give({ languages: ["ur"], interests: ["music"] });
  await app.pass();
  console.info("own changed:", off(at(app, "Send friend request")), lines(app).join(" | "));
});

it("OWN NULL first, then loaded", async () => {
  let give: (own: typeof OWN | null) => void = () => undefined;
  const Holder = () => {
    const [own, setOwn] = React.useState<typeof OWN | null>(null);
    give = setOwn;
    return screen(own);
  };
  app = mount(React.createElement(Holder));
  await app.pass();
  expect(app.text()).not.toContain("You both");
  expect(lines(app)).toContain(HELLO);
  give(OWN);
  await app.pass();
  expect(app.text()).toContain("You both like music and speak English");
});
export type _ = Drawn;
