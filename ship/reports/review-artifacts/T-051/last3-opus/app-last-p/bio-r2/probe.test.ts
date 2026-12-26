// Review only: T-055 b3 and b4 from the app's own root, with the real React. Each test says what a person should get.
import { startApp, type App } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/realApp/world";
import { ME, FRIEND, FRIENDSHIP, makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
import { AccessibilityInfo } from "react-native";
import { ApiClient } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/api/client";
import { bioProblem } from "@yaarian/shared";

let app: App;
beforeEach(() => {
  jest.useFakeTimers();
  sent = jest.spyOn(ApiClient.prototype, "saveMyProfile");
});
afterEach(async () => {
  app.unmount();
  await jest.advanceTimersByTimeAsync(0);
  jest.useRealTimers();
  jest.restoreAllMocks();
});
const press = async (label: string) => {
  app.find(`button "${label}"`, ({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label).props.onPress?.();
  await app.pass();
};
const type = async (label: string, value: string) => {
  app.find(`field "${label}"`, ({ props }) => props.label === label && typeof props.onChangeText === "function").props.onChangeText?.(value);
  await app.pass();
};
const field = () => app.find("bio field", ({ props }) => props.label === "About you").props.value;
const start = async (before?: (server: App["server"]) => void) => {
  app = startApp();
  before?.(app.server);
  await app.pass();
  await app.online();
};
const mine = () => app.server.profile as unknown as { bio?: string; languages: string[]; interests: string[] };
/** The bio that the contract leaves at the server after what the app has sent: a missing key leaves it as it is. The
 * simulated server of the walk erases it then, against the contract, so it is not asked. */
let sent: jest.SpyInstance;
const bioAfter = (stored: string | undefined) => {
  const [update] = sent.mock.calls.at(-1) as [{ bio?: string | null }];
  return "bio" in update ? (update.bio ?? undefined) : stored;
};
const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";

describe("an unknown question of a later server", () => {
  it("friends: the list of friends stays readable, with or without the opener", async () => {
    await start((server) => {
      Object.assign(server.friends[0]!, { opener: { askedBy: FRIEND, introPromptId: "ask_dream" } });
    });
    expect(app.text()).toContain("calm_fox");
    expect(app.text()).not.toContain("Something went wrong");
  });

  it("friends: one friend with an unknown opener does not take the others away", async () => {
    await start((server) => {
      server.friends.push({ id: "fshp_YYYYYYYYYYYYYYYYYYYYYY", friend: OTHER, friendHandle: "quiet_owl", since: "2026-12-25T10:00:00.000Z", opener: { askedBy: OTHER, introPromptId: "ask_dream" } } as never);
    });
    expect(app.text()).toContain("calm_fox");
  });

  it("requests: accepting one says no error, and it is gone from the list", async () => {
    await start((server) => {
      server.requests = [{ ...makeRequest({ from: OTHER, expiresAt: "2027-01-20T10:00:00.000Z" }), introPromptId: "ask_dream" as never }];
    });
    await press("Requests");
    expect(app.text()).toContain("Would like to connect");
    await press("Accept");
    expect(app.server.requests[0]!.status).toBe("accepted"); // the server did it
    expect(app.text()).not.toContain("Something went wrong");
    expect(app.text()).toContain("No requests waiting.");
  });
});

describe("Edit your profile", () => {
  it("a new language does not bring back an old bio that was emptied meanwhile (staff, or the other phone)", async () => {
    await start((server) => void Object.assign(server.profile!, { bio: "something rude" }));
    delete (app.server.profile as { bio?: string }).bio; // staff emptied it, or the other phone did
    await app.away();
    await app.pass(60_000);
    await press("Settings");
    await press("Edit your profile");
    await press("music"); // takes the interest away; the bio is not touched
    await press("Save profile");
    expect(mine().interests).toEqual([]);
    expect(bioAfter(undefined)).toBeUndefined();
  });

  it("a new language does not undo a bio that was written on the other phone", async () => {
    await start((server) => void Object.assign(server.profile!, { bio: "old words" }));
    Object.assign(app.server.profile!, { bio: "new words" });
    await press("Settings");
    await press("Edit your profile");
    await press("music");
    await press("Save profile");
    expect(bioAfter("new words")).toBe("new words");
  });

  it("a bio that this app's rules refuse is not erased by a change of an interest", async () => {
    const stored = "Lived in Dubai 2010-2015";
    expect(bioProblem(stored)).toBe("contact"); // today's rules refuse it; another version's took it
    await start((server) => void Object.assign(server.profile!, { bio: stored }));
    await press("Settings");
    await press("Edit your profile");
    await press("music");
    await press("Save profile");
    expect(bioAfter(stored)).toBe(stored);
  });

  it("a saved language that the catalog has no more: Save does something or says something", async () => {
    await start((server) => void Object.assign(server.profile!, { languages: ["en", "sd"] }));
    await press("Settings");
    await press("Edit your profile");
    await type("About you", "New words");
    const before = app.text();
    await press("Save profile");
    expect(app.text()).not.toBe(before);
  });

  it("keeps the words while the app goes away, loses its connection and comes back", async () => {
    await start();
    await press("Settings");
    await press("Edit your profile");
    await type("About you", "half a sentence");
    await app.away();
    await app.reconnect();
    await app.pass(10_000);
    expect(field()).toBe("half a sentence");
  });

  it("keeps the words beneath 'Please update', and says nothing there", async () => {
    await start();
    await press("Settings");
    await press("Edit your profile");
    await type("About you", "half a sentence");
    app.server.refusal = "client_too_old";
    await press("Save profile");
    await app.pass(1_000);
    expect(app.text()).toContain("Not now");
    await press("Not now");
    expect(field()).toBe("half a sentence");
  });

  it("a wrong text is said aloud on an iPhone, as on the registration", async () => {
    const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    await start();
    await press("Settings");
    await press("Edit your profile");
    await type("About you", "me@example.com");
    await press("Save profile");
    expect(said.mock.calls.map(([words]) => words).join()).toContain("Please leave out links");
  });
});

describe("what holds", () => {
  it("accepting a hello stays on Requests", async () => {
    await start((server) => {
      server.friends.push({ id: "fshp_YYYYYYYYYYYYYYYYYYYYYY", friend: OTHER, friendHandle: "quiet_owl", since: "2026-12-25T10:00:00.000Z" });
      server.requests = [makeRequest({ from: OTHER, expiresAt: "2027-01-20T10:00:00.000Z" })];
    });
    await press("Requests");
    await press("Accept");
    expect(app.text()).toContain("No requests waiting.");
  });

  it("the one who asked finds the question on top of the chat, also after a re-read", async () => {
    await start((server) => void Object.assign(server.friends[0]!, { opener: { askedBy: ME, introPromptId: "ask_tea" } }));
    await press("calm_fox");
    expect(app.text()).toContain("You asked: Tea or coffee");
    await app.away();
    await app.pass(10_000);
    expect(app.text()).toContain("You asked: Tea or coffee");
    expect(app.server.friends[0]!.id).toBe(FRIENDSHIP);
  });
});
