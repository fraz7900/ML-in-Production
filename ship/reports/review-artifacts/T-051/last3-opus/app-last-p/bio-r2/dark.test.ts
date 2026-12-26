// Review only, round 2: the edit form, its question, its mistakes and a profile with a bio, in light and in dark.
import { A, world, type World } from "./kit";
import { useColorScheme } from "react-native";
import { faults } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/lookWalk";

let w: World;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  w.app.unmount();
  jest.useRealTimers();
});

describe.each(["light", "dark"] as const)("%s", (scheme) => {
  const looks = (part: string) => {
    expect(w.app.text()).toContain(part);
    expect(faults(w.app.drawn(), scheme)).toEqual([]);
  };
  const start = async (options?: Parameters<typeof world>[0]) => {
    (useColorScheme as jest.Mock).mockReturnValue(scheme);
    w = world(options);
    await w.app.pass();
  };
  it("the form, a mistake, chips that the list no longer has, and both questions", async () => {
    await start({ profile: { languages: ["en", "sd"] } });
    await w.edit();
    looks("About you");
    await w.press("Save profile");
    looks("Please remove any language or interest");
    await w.press("sd");
    await w.type("About you", "me@example.com");
    await w.press("Save profile");
    looks("Please leave out links");
    await w.press("Back");
    looks("Keep editing");
    await w.press("Keep editing");
    await w.press("Friends");
    looks("Keep editing");
    expect(w.app.problems).toEqual([]);
  });
  it("while a saving runs: closed fields and chips", async () => {
    await start();
    await w.edit();
    await w.type("About you", "second words");
    w.hold.add("PUT /v1/me/profile");
    await w.press("Save profile");
    looks("About you");
  });
  it("reading, and a reading that failed", async () => {
    await start();
    w.server.broken.set("GET /v1/me/profile", [500, "internal"]);
    await w.edit();
    looks("Try again");
  });
  it("somebody's card and profile with a bio, the question, the choices", async () => {
    await start({ own: { discovery: [{ accountId: A, handle: "quiet_owl", interests: ["music"], languages: ["en"], bio: "Tea and books" }] } });
    await w.press("Find friends");
    await w.press("English");
    await w.press("Browse");
    looks("In their own words");
    await w.press(w.app.drawn().find(({ props, words }) => typeof props.onPress === "function" && props.label === undefined && words.includes("quiet_owl"))!.words);
    await w.press("Choose other words");
    await w.press("Ask a question");
    looks("Tea or coffee");
  });
});
