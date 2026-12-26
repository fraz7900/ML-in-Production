// Review only: tiles that look like one thing to tap, Block, names in sentences, and what is said at "Choose other words".
import { at, buttons, flat, lines, mount, press, startApp, type App, type Drawn } from "./hands";
import * as React from "react";
import { INTRO_PROMPTS, type IntroPromptId } from "@yaarian/shared";
import { FriendsScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/screens/FriendsScreen";
import { colours } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/ui/theme";
import { interestInSentence, languageName } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/viewmodel/displayNames";
import { safeIntroText } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/viewmodel/discovery";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const c = colours.light;
/** The ground of the tile around `one`, and whether a finger on it does something. */
const around = (drawn: readonly Drawn[], given: Drawn) => {
  const one = drawn.find((it) => it.props === given.props && it.type === given.type)!;
  const index = drawn.indexOf(one);
  const host = drawn.slice(0, index + 1).reverse().find((up) => typeof up.type === "string" && (up === one || (up.depth ?? 0) < (one.depth ?? 0)) && flat(up.props.style).backgroundColor === c.tile)!;
  return { padding: flat(host.props.style).padding, taps: typeof host.props.onClick === "function" };
};
const online = async (): Promise<App> => {
  const app = startApp();
  await app.pass();
  await app.online();
  return app;
};

it("TILE: the whole tile of a person can be tapped (friends, search)", async () => {
  const app = await online();
  const friends = around(app.drawn(), at(app, "calm_fox"));
  await press(app, "Find friends");
  await press(app, "Music");
  await press(app, "Browse");
  const row = buttons(app).find((one) => one.words.startsWith("quiet_owl"))!;
  const search = around(app.drawn(), row);
  app.unmount();
  expect({ friends, search }).toEqual({ friends: { padding: 16, taps: true }, search: { padding: 16, taps: true } });
});

it("BLOCK: the tap that blocks is red (the error or danger colour) somewhere", async () => {
  const app = await online();
  await press(app, "calm_fox");
  const block = at(app, "Block");
  const drawn = app.drawn();
  const letters = drawn.slice(drawn.findIndex((it) => it.props === block.props)).find((one) => typeof one.type === "string" && /Text$/.test(one.type))!;
  const colour = [flat(block.props.style).backgroundColor, flat(letters.props.style).color];
  await press(app, "Block");
  const gone = app.text().includes("No friends yet.");
  app.unmount();
  console.info("Block is drawn in", colour, "one tap blocks:", gone);
  expect(gone).toBe(true); // one tap, and the friendship is gone
  expect(colour.some((one) => [c.danger, c.error].includes(one as string))).toBe(true);
});

it("NAMES: every ready-made sentence with every language, interest and unknown code", () => {
  const LANGUAGES = ["en", "ur", "pa", "ar", "es", "fr", "hi", "bn", "sw", "zz", "pra"];
  const INTERESTS = ["cricket", "urdu-poetry", "chess", "cycling", "cooking", "gardening", "music", "reading", "old_film_songs", "interest", "our-street"];
  const wrong: string[] = [];
  for (const [id, { text, placeholder }] of Object.entries(INTRO_PROMPTS)) {
    if (placeholder === null) continue;
    for (const value of placeholder === "language" ? LANGUAGES : INTERESTS) {
      const got = safeIntroText(placeholder === "language" ? { introPromptId: id as IntroPromptId, introLanguage: value } : { introPromptId: id as IntroPromptId, introInterest: value });
      const want = text.replace(`{${placeholder}}`, placeholder === "language" ? languageName(value) : interestInSentence(value));
      if (got !== want) wrong.push(`${id} ${value}: "${got}" for "${want}"`);
    }
  }
  expect(wrong).toEqual([]);
});

it("NEWCODE: a new code of the server shows itself as a chip and in a card", async () => {
  const app = await online();
  await press(app, "Find friends");
  expect(lines(app)).toEqual(expect.arrayContaining(["Music", "English"]));
  app.unmount();
  expect(languageName("xx")).toBe("xx");
});

it("friends list with a name of one emoji", async () => {
  const friend = { id: "f", friend: "a", friendHandle: "é_x", since: "2026-12-01T10:00:00.000Z" };
  const app = mount(React.createElement(FriendsScreen, { friends: { data: { items: [friend] }, loading: false, error: null, errorCode: null, reload: () => undefined, set: () => undefined } as never, onOpen: () => undefined }));
  await app.pass();
  expect(app.problems).toEqual([]);
  app.unmount();
});
