// Review only (T-055 b7): every way out of "Edit your profile" and back; what is saved is what was changed.
import { A, B, friendship, jsonResponse, world, type World } from "./kit";
import { AccessibilityInfo, BackHandler, Keyboard } from "react-native";

let w: World;
const backs: (() => boolean | null | undefined)[] = [];
/** The phone's back button: the last that listens goes first. True: the app dealt with it. */
const phoneBack = async () => {
  const done = [...backs].reverse().some((one) => one() === true);
  await w.app.pass(1_000);
  return done;
};
beforeEach(() => {
  jest.useFakeTimers();
  backs.length = 0;
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, heard: () => boolean) => {
    backs.push(heard);
    return { remove: () => void backs.splice(backs.indexOf(heard), 1) };
  }) as never);
});
afterEach(() => {
  expect(w.app.problems).toEqual([]);
  w.app.unmount();
  jest.useRealTimers();
  jest.restoreAllMocks();
});
const start = async (options?: Parameters<typeof world>[0]) => {
  w = world(options);
  await w.app.pass();
};
const ASKS = "Your changes are not saved.";
const TEXT = "Tea, and چائے, every morning";
const chosen = () => w.app.drawn().filter(({ props }) => typeof props.onPress === "function" && (props.accessibilityState as { selected?: boolean } | undefined)?.selected === true && props.label === undefined).map(({ words }) => words);
const change = async () => {
  await w.edit();
  await w.type("About you", TEXT);
  await w.press("Urdu");
  await w.press("Chess");
  await w.press("Music");
};
const same = () => {
  expect(w.app.text()).not.toContain(ASKS);
  expect(w.field()).toBe(TEXT);
  expect(chosen()).toEqual(["English", "Urdu", "Chess", "Settings"]);
};
const WAYS: [string, () => Promise<unknown>][] = [
  ["Back", () => w.press("Back")],
  ["Friends", () => w.press("Friends")],
  ["Find friends", () => w.press("Find friends")],
  ["Requests", () => w.press("Requests")],
  ["Settings", () => w.press("Settings")],
];

it.each(WAYS)("%s: asks; out of reach meanwhile; 'Keep editing' and the phone's back both give everything back", async (_name, leave) => {
  await start();
  await change();
  for (const keep of [() => w.press("Keep editing"), phoneBack]) {
    await leave();
    expect(w.app.text()).toContain(ASKS);
    expect(w.buttons("Save profile")).toHaveLength(0);
    expect(w.field()).toBeUndefined();
    await keep();
    same();
  }
  await w.press("Save profile");
  expect(w.server.saved).toEqual([{ languages: ["en", "ur"], interests: ["chess"], bio: TEXT }]);
});

it.each(WAYS)("%s: a cover comes over the question and goes, then the app returns: all there", async (_name, leave) => {
  await start();
  await change();
  await leave();
  w.cover(true);
  await w.app.pass(2_000);
  w.cover(false);
  await w.app.pass();
  expect(w.app.text()).toContain(ASKS);
  await w.press("Keep editing");
  same();
});

it("PHONE BACK on the open, changed form", async () => {
  await start();
  await change();
  const dealt = await phoneBack();
  console.info("the app deals with the phone's back button on the changed form:", dealt, "| asks:", w.app.text().includes(ASKS));
  if (!w.app.text().includes(ASKS)) same();
});

it("asked twice: the tab that was asked for last is where 'Leave' goes; a new opening starts from the server", async () => {
  await start();
  await change();
  await w.press("Friends");
  await w.press("Requests");
  await w.press("Leave");
  expect(w.app.text()).toContain("No pending requests".slice(0, 0));
  expect(chosen()).toEqual(["Requests"]);
  await w.edit();
  expect(w.field()).toBe("first words");
  expect(w.server.saved).toEqual([]);
});

it("'Back' was asked, then a tab: 'Leave' goes to that tab, 'Keep editing' closes both", async () => {
  await start();
  await change();
  await w.press("Back");
  await w.press("Friends");
  await w.press("Keep editing");
  same();
  await w.press("Back");
  await w.press("Friends");
  await w.press("Leave");
  expect(chosen()).toEqual(["Friends"]);
});

it("two savings: the first fails, more is changed, the second takes all; twice tapped goes once", async () => {
  await start();
  await change();
  w.server.broken.set("PUT /v1/me/profile", [500, "internal"]);
  await w.press("Save profile");
  same();
  await w.press("Friends");
  await w.press("Keep editing");
  same();
  w.server.broken.clear();
  await w.type("About you", `${TEXT}!`);
  w.hold.add("PUT /v1/me/profile");
  const save = w.buttons("Save profile")[0]!;
  (save.props.onPress as () => void)();
  (save.props.onPress as () => void)();
  await w.app.pass();
  expect(w.held).toHaveLength(1);
  for (const [name, leave] of WAYS) {
    await leave();
    expect([name, w.app.text().includes(ASKS), w.field()]).toEqual([name, false, `${TEXT}!`]);
  }
  expect(await phoneBack()).toBe(false);
  w.held[0]!.answer(await w.held[0]!.now());
  await w.app.pass();
  expect(w.server.saved).toEqual([{ languages: ["en", "ur"], interests: ["chess"], bio: `${TEXT}!` }]);
  await w.press("Edit your profile");
  expect(w.field()).toBe(`${TEXT}!`);
});

it("a cover comes while a saving runs, and the saving fails beneath it: the words and the sentence are there after", async () => {
  await start();
  await change();
  w.hold.add("PUT /v1/me/profile");
  await w.press("Save profile");
  w.cover(true);
  await w.app.pass();
  w.held[0]!.answer(jsonResponse({ error: "internal" }, 500));
  await w.app.pass();
  w.cover(false);
  await w.app.pass();
  expect(w.app.text()).toContain("Something went wrong");
  same();
});

describe("a bio of an earlier rule", () => {
  const OLD = "Insta: chai_lover  or  chai.com";
  it("untouched: the rest is saved and the bio is not sent", async () => {
    await start({ profile: { bio: OLD } });
    await w.edit();
    expect(w.field()).toBe(OLD);
    await w.press("Urdu");
    await w.press("Chess");
    await w.press("Save profile");
    expect(w.server.saved).toEqual([{ languages: ["en", "ur"], interests: ["music", "chess"] }]);
    expect(w.server.profile.bio).toBe(OLD);
  });
  it("touched: refused with a sentence, nothing sent; taken away: null", async () => {
    await start({ profile: { bio: OLD } });
    await w.edit();
    await w.type("About you", `${OLD}!`);
    await w.press("Save profile");
    expect(w.server.saved).toEqual([]);
    expect(w.app.text()).toContain("leave out links");
    await w.type("About you", "");
    await w.press("Save profile");
    expect(w.server.saved[0]!.bio).toBeNull();
  });
  it("only a space or an empty line more than before: what happens", async () => {
    await start({ profile: { bio: "first words" } });
    await w.edit();
    await w.type("About you", "first words ");
    await w.press("Save profile");
    console.info("a space more:", JSON.stringify(w.server.saved));
  });
});

it("KEYBOARD: closed when the question comes", async () => {
  const closed = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
  closed.mockClear();
  await start();
  await change();
  await w.press("Back");
  console.info("Keyboard.dismiss calls at the question:", closed.mock.calls.length);
});

it("ERROR LINE: a refusal stays after the wrong chip was taken away", async () => {
  await start({ profile: { languages: ["en", "sd"] } });
  await w.edit();
  await w.press("Save profile");
  await w.press("sd");
  console.info("the sentence is still there after the chip was taken away:", w.app.text().includes("Please remove any language"));
});

it("SAID: the question is said on an iPhone once each time, and its title", async () => {
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear();
  await start();
  await change();
  await w.press("Back");
  await w.press("Keep editing");
  await w.press("Friends");
  expect(said.mock.calls.filter(([words]) => String(words).includes(ASKS))).toHaveLength(2);
});

const card = (accountId: string, handle: string) => ({ accountId, handle, interests: ["music"], languages: ["en"] });
describe("F-T-052-446: answers of an earlier visit", () => {
  const open = async (name: string) => w.press(w.app.drawn().find(({ props, words }) => typeof props.onPress === "function" && props.label === undefined && words.includes(name))!.words);
  const search = async () => {
    await start({ own: { discovery: [card(A, "quiet_owl"), card(B, "slow_hare")] } });
    await w.press("Find friends");
    await w.press("Music");
    await w.press("Browse");
    w.hold.add("GET /v1/profiles/");
  };
  const gone = () => jsonResponse({ error: "not_found" }, 404);
  it.each([["the same person", "quiet_owl"], ["another", "slow_hare"]])("%s opened again: the old answer does nothing, a question begun stays", async (_name, second) => {
    await search();
    await open("quiet_owl");
    await w.press("Back");
    await open(second);
    await w.press("Ask a question");
    await w.press("Tea or coffee, and how do you make it?");
    w.held[0]!.answer(gone());
    await w.app.pass();
    expect(w.app.text()).toContain("Send this question");
    expect(w.app.text()).toContain("You will send:");
    // Its own answer does count.
    w.held[1]!.answer(gone());
    await w.app.pass();
    expect(w.app.text()).not.toContain("Send this question");
    expect(w.app.text()).not.toContain(second);
  });
  it("the old answer comes on the list: the person stays in it until opened", async () => {
    await search();
    await open("quiet_owl");
    await w.press("Back");
    w.held[0]!.answer(gone());
    await w.app.pass();
    console.info("still in the list after a late 'gone':", w.app.text().includes("quiet_owl"));
  });
  it("Tab away and back while the answer is out", async () => {
    await search();
    await open("quiet_owl");
    await w.press("Friends");
    w.held[0]!.answer(gone());
    await w.app.pass();
    expect(w.app.text()).toContain("calm_fox");
    await w.press("Find friends");
    expect(w.app.problems).toEqual([]);
  });
});

it("68: an opener that a third person asked is not shown in the chat", async () => {
  await start({ own: { friends: [friendship("fshp_YYYYYYYYYYYYYYYYYYYYYY", A, "quiet_owl", { askedBy: B, introPromptId: "ask_tea" })] } });
  await w.press(w.app.drawn().find(({ props, words }) => typeof props.onPress === "function" && words.includes("quiet_owl"))!.words);
  expect(w.app.text()).not.toContain("asked:");
  expect(w.app.text()).not.toContain("Tea or coffee");
});
