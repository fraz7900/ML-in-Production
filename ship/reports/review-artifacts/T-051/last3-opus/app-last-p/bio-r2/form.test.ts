// Review only, round 2: "Edit your profile", leaving it and coming back. Each test says what a person should get.
import { world, type World } from "./kit";
import { AccessibilityInfo } from "react-native";

let w: World;
const start = async (options?: Parameters<typeof world>[0]) => {
  w = world(options);
  await w.app.pass();
};
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  w.app.unmount();
  jest.useRealTimers();
  jest.restoreAllMocks();
});
const ASKS = "Your changes are not saved.";

describe("leaving with changed words", () => {
  it("another tab, then 'Keep editing': the words are still there", async () => {
    await start();
    await w.edit();
    await w.type("About you", "a long text about me");
    await w.press("Friends");
    expect(w.app.text()).toContain(ASKS);
    await w.press("Keep editing");
    expect(w.field()).toBe("a long text about me");
  });
  it("another tab, then 'Keep editing': a changed language is still there", async () => {
    await start();
    await w.edit();
    await w.press("Urdu");
    await w.press("Friends");
    await w.press("Keep editing");
    await w.press("Save profile");
    expect(w.server.saved.at(-1)!.languages).toEqual(["en", "ur"]);
  });
  it("'Back', then 'Keep editing': the words are still there", async () => {
    await start();
    await w.edit();
    await w.type("About you", "a long text about me");
    await w.press("Back");
    expect(w.app.text()).toContain(ASKS);
    await w.press("Keep editing");
    expect(w.field()).toBe("a long text about me");
  });
  it("the tab 'Settings' itself does not throw the words away without a question", async () => {
    await start();
    await w.edit();
    await w.type("About you", "a long text about me");
    await w.press("Settings");
    expect(w.app.text().includes(ASKS) || w.field() === "a long text about me").toBe(true);
  });
  it("the question over a tab, then the tab 'Settings': a new opening asks nothing", async () => {
    await start();
    await w.edit();
    await w.type("About you", "a long text about me");
    await w.press("Friends");
    await w.press("Settings");
    if (w.buttons("Edit your profile").length === 0) return; // the question simply stays: right too
    await w.press("Edit your profile");
    expect(w.app.text()).not.toContain(ASKS);
  });
  it("a tab while the saving runs, then its answer: a new opening asks nothing", async () => {
    await start();
    await w.edit();
    await w.type("About you", "second words");
    w.hold.add("PUT /v1/me/profile");
    await w.press("Save profile");
    await w.press("Friends");
    w.held[0]!.answer(await w.held[0]!.now());
    await w.app.pass();
    w.hold.clear();
    if (w.buttons("Edit your profile").length > 0) await w.press("Edit your profile");
    expect(w.app.text()).not.toContain(ASKS);
  });
  it("without a change nothing is asked, by 'Back' and by a tab", async () => {
    await start();
    await w.edit();
    await w.press("Back");
    expect(w.app.text()).not.toContain(ASKS);
    await w.press("Edit your profile");
    await w.press("Friends");
    expect(w.app.text()).toContain("calm_fox");
  });
  it("'Leave' leaves, to the tab that was asked for, and sends nothing", async () => {
    await start();
    await w.edit();
    await w.type("About you", "a long text about me");
    await w.press("Friends");
    await w.press("Leave");
    expect(w.app.text()).toContain("calm_fox");
    expect(w.server.saved).toEqual([]);
  });
  it("a cover comes and goes: the words are there", async () => {
    await start();
    await w.edit();
    await w.type("About you", "a long text about me");
    w.cover(true);
    await w.app.pass();
    w.cover(false);
    await w.app.pass();
    expect(w.field()).toBe("a long text about me");
  });
});

describe("the bio is sent only if the person changed it", () => {
  it("changed and changed back: not sent, although staff emptied it meanwhile", async () => {
    await start();
    await w.edit();
    await w.type("About you", "first words!");
    await w.type("About you", "first words");
    const { bio: _gone, ...rest } = w.server.profile;
    w.server.profile = rest;
    await w.press("Urdu");
    await w.press("Save profile");
    expect(w.server.saved[0]).not.toHaveProperty("bio");
  });
  it("changed and changed back: 'Back' asks nothing", async () => {
    await start();
    await w.edit();
    await w.type("About you", "first words!");
    await w.type("About you", "first words");
    await w.press("Back");
    expect(w.app.text()).not.toContain(ASKS);
  });
  it("a bio of an earlier rule, touched and put back: a new language can be saved", async () => {
    await start({ profile: { bio: "see example.com" } });
    await w.edit();
    await w.type("About you", "see example.co");
    await w.type("About you", "see example.com");
    await w.press("Urdu");
    await w.press("Save profile");
    expect(w.server.saved).toHaveLength(1);
  });
  it("staff empty the bio between opening and saving: it stays empty", async () => {
    await start();
    await w.edit();
    const { bio: _gone, ...rest } = w.server.profile;
    w.server.profile = rest;
    await w.press("Urdu");
    await w.press("Save profile");
    expect(w.server.profile).not.toHaveProperty("bio");
  });
  it("the person takes the bio away: null is sent", async () => {
    await start();
    await w.edit();
    await w.type("About you", "  \n ");
    await w.press("Save profile");
    expect(w.server.saved[0]!.bio).toBeNull();
  });
});

describe("reading the profile when the form opens", () => {
  it.each([["offline", "offline" as const, "Can't reach Yaarian"], ["500", [500, "internal"] as [number, string], "Something went wrong"]])(
    "a reading that fails (%s) says the app's own sentence, and 'Try again' works",
    async (_name, broken, sentence) => {
      await start();
      w.server.broken.set("GET /v1/me/profile", broken);
      await w.edit();
      expect(w.app.text()).toContain("Try again");
      expect(w.app.text()).not.toContain("About you");
      w.server.broken.clear();
      const said = w.app.text();
      await w.press("Try again");
      expect(w.field()).toBe("first words");
      expect(said).toContain(sentence);
    },
  );
  it("while it is read there is a way back", async () => {
    await start();
    w.hold.add("GET /v1/me/profile");
    await w.edit();
    expect(w.app.text()).toContain("Loading");
    expect(w.buttons("Back")).toHaveLength(1);
  });
  it("opened twice, the older answer comes last: the newer one stands", async () => {
    await start();
    w.hold.add("GET /v1/me/profile");
    await w.edit();
    await w.press("Friends");
    w.server.profile = { ...w.server.profile, bio: "newer words" };
    await w.edit();
    w.held[1]!.answer(w.held[1]!.then);
    await w.app.pass();
    expect(w.field()).toBe("newer words");
    w.held[0]!.answer(w.held[0]!.then);
    await w.app.pass();
    expect(w.field()).toBe("newer words");
  });
  it("Save, 'Back' and open again before the server has saved: the first saving is not undone by the second", async () => {
    await start();
    await w.edit();
    await w.press("Urdu");
    w.hold.add("PUT /v1/me/profile");
    await w.press("Save profile");
    await w.press("Back");
    await w.press("Edit your profile"); // reads the old languages
    w.held[0]!.answer(await w.held[0]!.now()); // now the first saving lands
    await w.app.pass();
    w.hold.clear();
    await w.type("About you", "new words");
    await w.press("Save profile");
    expect(w.server.profile.languages).toEqual(["en", "ur"]);
  });
});

describe("'Back' while a saving runs", () => {
  it("and the saving fails: the person is asked before, or told after", async () => {
    await start();
    await w.edit();
    await w.type("About you", "a long text about me");
    w.hold.add("PUT /v1/me/profile");
    await w.press("Save profile");
    await w.press("Back");
    const asked = w.app.text().includes(ASKS);
    const { jsonResponse } = jest.requireActual("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/fixtures");
    w.held[0]!.answer(jsonResponse({ error: "internal" }, 500));
    await w.app.pass();
    expect(asked || w.app.text().includes("Something went wrong") || w.field() === "a long text about me").toBe(true);
  });
});

describe("the rest of the form", () => {
  it("a language and an interest that the list no longer has can be taken away, and Save says why it waits", async () => {
    await start({ profile: { languages: ["en", "sd"], interests: ["music", "old-films"] } });
    await w.edit();
    await w.press("Save profile");
    expect(w.app.text()).toContain("Please remove any language or interest");
    await w.press("sd");
    await w.press("Old films");
    await w.press("Save profile");
    expect(w.server.saved[0]).toEqual({ interests: ["music"], languages: ["en"] });
  });
  it("closed while saving; a failure opens it again with every word", async () => {
    await start();
    await w.edit();
    await w.type("About you", "second words");
    w.hold.add("PUT /v1/me/profile");
    await w.press("Save profile");
    await expect(w.type("About you", "x")).rejects.toThrow("closed");
    await expect(w.press("Urdu")).rejects.toThrow("off");
    const { jsonResponse } = jest.requireActual("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/fixtures");
    w.held[0]!.answer(jsonResponse({ error: "internal" }, 500));
    await w.app.pass();
    expect(w.app.text()).toContain("Something went wrong");
    expect(w.field()).toBe("second words");
    w.hold.clear();
    await w.press("Save profile");
    expect(w.server.profile.bio).toBe("second words");
  });
  it("the same mistake twice is said twice on an iPhone", async () => {
    const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    said.mockClear(); // React Native gives a mock already, which counts on from test to test
    await start();
    await w.edit();
    await w.type("About you", "me@example.com");
    await w.press("Save profile");
    await w.press("Save profile");
    expect(said.mock.calls.filter(([words]) => String(words).includes("leave out links"))).toHaveLength(2);
  });
  it("counts what the rule counts", async () => {
    await start();
    await w.edit();
    await w.type("About you", `  ${"a".repeat(160)}\n\n`);
    expect(w.app.text()).toContain("160 of 160");
  });
  it("draws without a problem, start to end", async () => {
    await start();
    await w.edit();
    await w.press("Urdu");
    await w.press("Friends");
    await w.press("Keep editing");
    expect(w.app.problems).toEqual([]);
  });
});
