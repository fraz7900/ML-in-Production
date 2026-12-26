// T-048 A7e: a walk through every screen with the real React, from the app's own root. A step is red when what it
// expects is not there, and when React or the app has said that something is wrong.
import { renderIntro } from "@yaarian/shared";
import { readdirSync } from "fs";
import { join } from "path";

import { startApp, GOOD_CODE, USED_CODE, type App } from "../test-support/realApp/world";
import { ADULT_DECLARATION, TERMS_ACCEPTANCE } from "../src/viewmodel/register";
import { CLOSE_AND_MAKE, GIVE_UP, GO_BACK, MAKE_NEW_ACCOUNT, SESSION_ENDED_TEXT, SIGN_OUT_FOR_GOOD, SIGN_OUT_TITLE, STAY_SIGNED_IN, STORAGE_READ_TEXT, TRY_AGAIN } from "../src/viewmodel/accountTexts";
import { DELETE_ENTRY, DELETE_FOR_GOOD, DELETE_TITLE, KEEP_ACCOUNT } from "../src/viewmodel/deletionTexts";
import { CHAT_GONE_TEXT } from "../src/viewmodel/goneTexts";
import { CODE_REFUSED_TEXT, INVITATION_LABEL } from "../src/viewmodel/invitationTexts";
import { UPDATE_LINE, UPDATE_TITLE } from "../src/viewmodel/updateTexts";

/** Screens that nothing in the app shows yet. One that is mounted later is red until the walk goes there. */
const PARKED = ["ConsentToggle", "SettingsScreen"];
const SCREENS = join(__dirname, "../src/screens");
const seen = new Set<unknown>();
let app: App;

beforeEach(() => jest.useFakeTimers());
afterEach(async () => {
  const { problems } = app;
  app.unmount(); // every clean-up runs; what it says is kept too
  await jest.advanceTimersByTimeAsync(0);
  // React 19 says nothing of a state set after the end, so what would set it is looked for: a timer still waiting.
  const waiting = jest.getTimerCount();
  jest.useRealTimers();
  jest.restoreAllMocks();
  expect([problems, waiting]).toEqual([[], 0]);
});

const look = async (ms = 0) => {
  await app.pass(ms);
  for (const one of app.drawn(true)) seen.add(one.type);
  expect(app.problems).toEqual([]);
};
const start = async (options?: Parameters<typeof startApp>[0]) => {
  app = startApp(options);
  await look();
};
/** A tap on what can be reached: a button by its label, else a row or a chip by the words on it. */
const press = async (label: string) => {
  const found = app.find(`button "${label}"`, ({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
  expect([label, found.props.disabled === true]).toEqual([label, false]);
  found.props.onPress?.();
  await look();
};
const type = async (label: string, value: string) => {
  app.find(`field "${label}"`, ({ props }) => props.label === label && typeof props.onChangeText === "function").props.onChangeText?.(value);
  await look();
};
const toggle = async (label: string) => {
  app.find(`switch "${label}"`, ({ props }) => props.accessibilityLabel === label && typeof props.onValueChange === "function").props.onValueChange?.(true);
  await look();
};
const shows = (words: string) => expect(app.text()).toContain(words);
/** Past the time in which the second tap of a double tap counts for nothing. */
const wait = () => look(1_000);
const online = async () => {
  await app.online();
  await look();
};

const fillForm = async () => {
  await type("Choose a handle", "me_here");
  await toggle(ADULT_DECLARATION);
  await toggle(TERMS_ACCEPTANCE);
  await press("Continue");
};
/** A code that is used up, then a good one. */
const enterCodes = async () => {
  await type(INVITATION_LABEL, USED_CODE);
  await press("Continue");
  shows(CODE_REFUSED_TEXT);
  await type(INVITATION_LABEL, GOOD_CODE);
  await press("Continue");
};

it("registers, finds people, asks, answers, chats, reports and blocks", async () => {
  await start({ signedIn: false });
  app.server.existing = true;
  await fillForm();
  await press(GO_BACK);
  app.server.existing = true;
  await press("Continue");
  await wait();
  await press(CLOSE_AND_MAKE);
  await enterCodes();
  await press("en");
  await press("music");
  await press("Save profile");
  await online();

  await press("Find friends");
  await press("music");
  await press("Browse");
  await press("Show more");
  shows("slow_hare");
  await press("quiet_owlen · music");
  await press(renderIntro({ introPromptId: "hi_connect" }));
  await press("Send friend request");
  shows("Friend request sent.");
  await press("Back");

  await press("Requests");
  await press("Accept");
  await press("Decline");
  shows("No requests waiting.");

  await press("Friends");
  await press("calm_fox");
  shows("hello abc");
  await type("Message", "see you");
  await press("Send");
  shows("see you");
  await press("Report message");
  await press("Report");
  await press("Report");
  await press("Report");
  await press("Harassment");
  await press("Send report");
  shows("Thanks, we received your report.");
  await press("Block");
  shows("No friends yet.");
});

it("opens the settings, signs out, registers again and deletes the account", async () => {
  await start();
  await online();
  await press("Settings");
  await press("Sign out on this phone");
  shows(SIGN_OUT_TITLE);
  await press(STAY_SIGNED_IN);
  await press("Sign out on this phone");
  await wait();
  await press(SIGN_OUT_FOR_GOOD);
  await fillForm();
  await enterCodes();
  await online();
  await press("Settings");
  await press(DELETE_ENTRY);
  shows(DELETE_TITLE);
  await press(KEEP_ACCOUNT);
  await press(DELETE_ENTRY);
  await wait();
  await press(DELETE_FOR_GOOD);
  shows("Your account is deleted.");
});

it("shows the suspension, lets it be lifted, and says when a sign-in has ended", async () => {
  await start();
  app.server.refusal = "suspended";
  await online();
  await press("Check again");
  await press("Sign out");
  await press("Cancel");
  app.server.refusal = null;
  await press("Check again");
  await online();
  shows("calm_fox");
  app.server.refusal = "unauthorized";
  await press("Requests");
  shows(SESSION_ENDED_TEXT);
});

it("says please update, loses the socket, goes away and comes back", async () => {
  await start();
  await online();
  await press("calm_fox");
  await type("Message", "half a sentence");
  await app.away();
  await app.reconnect();
  await look();
  expect(app.drawn().some((one) => one.props.value === "half a sentence")).toBe(true);
  app.server.friends = [];
  await look(3_000); // later than "just opened", which a return reads nothing for (T-052 A7f)
  await app.away();
  await look(2_000); // a return waits this long for a connection's opening
  shows(CHAT_GONE_TEXT);
  app.server.refusal = "client_too_old";
  await press("Requests");
  shows(UPDATE_TITLE);
  await press("Not now");
  shows(UPDATE_LINE);
});

it("says when the phone can't be read, tries again and gives up", async () => {
  await start({ locked: true });
  shows(STORAGE_READ_TEXT);
  app.lock();
  await press(TRY_AGAIN);
  shows(STORAGE_READ_TEXT);
  app.lock();
  await press(MAKE_NEW_ACCOUNT);
  await press(TRY_AGAIN);
  await press(MAKE_NEW_ACCOUNT);
  await wait();
  await press(GIVE_UP);
  shows("Choose a handle");
});

it("writes, edits, clears, and reads a bio (two lines in search, the whole text on the profile)", async () => {
  await start();
  await online();
  await press("Settings");
  await press("Edit your profile");
  shows("A few words. Everybody who finds you can read this.");
  shows("0 of 160");
  await type("About you", "reach me at test@example.com");
  await press("Save profile");
  shows("Please leave out links, addresses and phone numbers. You can share them in a chat with a friend.");
  expect(app.drawn().some((one) => one.props.value === "reach me at test@example.com")).toBe(true);
  await type("About you", "  New\n  bio  ");
  await press("Save profile");
  expect((app.server.profile as { bio?: string }).bio).toBe("New bio");
  await press("Edit your profile");
  shows("7 of 160");
  await press("Back");
  await press("Edit your profile");
  await type("About you", "");
  await press("Save profile");
  expect("bio" in app.server.profile!).toBe(false);
  app.server.bios[app.server.requests[0]!.from] = "Tea and books";
  await press("Find friends");
  await press("music");
  await press("Browse");
  shows("Tea and books");
  const bioLine = app.drawn().find((one) => one.props.numberOfLines === 2 && one.words === "Tea and books");
  expect(bioLine).toBeDefined();
  await press("quiet_owlTea and booksen · music");
  shows("Tea and books");
});

it("asks a question, hides voice_later, and lands in chat with the opener on top", async () => {
  await start();
  await online();
  await press("Find friends");
  await press("music");
  await press("Browse");
  await press("quiet_owlen · music");
  expect(app.text()).not.toContain(renderIntro({ introPromptId: "voice_later" }));
  await press("Ask a question");
  await press(renderIntro({ introPromptId: "ask_tea" }));
  await press("Send");
  shows("Friend request sent.");
  await press("Back");

  const questionReq = { ...app.server.requests[0]!, introPromptId: "ask_tea" as const };
  app.server.requests = [questionReq];
  app.server.friends = [
    {
      ...app.server.friends[0]!,
      friend: questionReq.from,
      friendHandle: "quiet_owl",
      opener: { askedBy: questionReq.from, introPromptId: "ask_tea" as const },
    } as (typeof app.server.friends)[number],
  ];
  await press("Requests");
  shows(renderIntro({ introPromptId: "ask_tea" }));
  await press("Accept");
  shows(`quiet_owl asked: ${renderIntro({ introPromptId: "ask_tea" })}`);
});

it("has walked every screen there is", () => {
  const missed = readdirSync(SCREENS).flatMap((file) =>
    Object.entries(jest.requireActual<Record<string, unknown>>(join(SCREENS, file)))
      .filter(([name, value]) => /^[A-Z][a-z]/.test(name) && typeof value === "function" && !seen.has(value))
      .map(([name]) => name),
  );
  expect(missed.sort()).toEqual(PARKED);
  app = startApp(); // for the common end
});
