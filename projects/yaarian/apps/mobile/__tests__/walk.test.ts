// T-048 A7e: a walk through every screen with the real React, from the app's own root. A step is red when what it
// expects is not there, and when React or the app has said that something is wrong.
import { renderIntro } from "@yaarian/shared";
import { readdirSync } from "fs";
import { join } from "path";

import { mount, type Drawn } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";
import { useContext } from "react";
import { startApp, GOOD_CODE, OTHER, USED_CODE, type App } from "../test-support/realApp/world";
import { CoveredContext, Underneath } from "../src/ui/Underneath";
import { ADULT_DECLARATION, TERMS_ACCEPTANCE } from "../src/viewmodel/register";
import { CLOSE_AND_MAKE, GIVE_UP, GO_BACK, MAKE_NEW_ACCOUNT, SESSION_ENDED_TEXT, SIGN_OUT_FOR_GOOD, SIGN_OUT_TITLE, STAY_SIGNED_IN, STORAGE_READ_TEXT, TRY_AGAIN } from "../src/viewmodel/accountTexts";
import { DELETE_ENTRY, DELETE_FOR_GOOD, DELETE_INSTEAD, DELETE_TITLE, KEEP_ACCOUNT } from "../src/viewmodel/deletionTexts";
import { CHAT_GONE_TEXT } from "../src/viewmodel/goneTexts";
import { CODE_REFUSED_TEXT, INVITATION_LABEL } from "../src/viewmodel/invitationTexts";
import { UPDATE_LINE, UPDATE_TITLE } from "../src/viewmodel/updateTexts";
import { ApiError } from "../src/api/errors";
import { messageFor } from "../src/hooks/useLoader";
import { BLOCK_CONFIRM_TEXT } from "../src/ui/ReportPanel";
import { DISCOVERY_LABELS } from "../src/viewmodel/labels";
import { FRIENDSHIP } from "../test-support/fixtures";

/** Screens that nothing in the app shows yet. One that is mounted later is red until the walk goes there. */
const PARKED = ["ConsentToggle", "SettingsScreen"];
const SCREENS = join(__dirname, "../src/screens");
const seen = new Set<unknown>();
let app: App;

/** The components of the screens and of the app's own parts: a button or a field is named after the one that draws it. */
const componentsIn = (folder: string) =>
  readdirSync(folder).flatMap((file) =>
    Object.entries(jest.requireActual<Record<string, unknown>>(join(folder, file)))
      .filter(([name, value]) => /^[A-Z][a-z]/.test(name) && typeof value === "function")
      .map(([name, value]) => [name, value] as const),
  );
let owners = new Set<unknown>();
beforeAll(() => {
  const parts = componentsIn(join(__dirname, "../src/ui")).filter(([name]) => !["Button", "Chip", "Field", "Row", "Screen", "Notice", "Tile", "CheckRow"].includes(name));
  owners = new Set([...componentsIn(SCREENS), ...parts].map(([, value]) => value));
});
/** Every button and field that was drawn, and those that the walk has pressed or typed into. */
const drawnControls = new Set<string>();
const usedControls = new Set<string>();
/** A part that takes a finger: a tap, typing or a switch. */
const isButton = (one: Drawn) => typeof one.type === "string" && typeof one.props.onClick === "function";
const isField = (one: Drawn) => typeof one.type === "string" && (typeof one.props.onChangeText === "function" || typeof one.props.onChange === "function");
const screenOf = () => {
  const all = app.drawn();
  const specific = all.find((one) => one.owner === "ProfileScreen" || one.owner === "ChatScreen");
  if (specific !== undefined) return specific.owner;
  return all.find((one) => typeof one.type === "function" && /Screen$/.test((one.type as { name?: string }).name ?? ""))?.owner ?? "";
};
const nameOf = (one: Drawn, screen = screenOf()) => {
  const label = (one.props["accessibilityLabel"] as string | undefined) ?? one.words;
  return one.owner === "SafetyPanel" ? `${screen} > ${one.owner}: ${label}` : `${one.owner}: ${label}`;
};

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
  for (const one of app.drawn()) if (one.touchable && (isButton(one) || isField(one))) drawnControls.add(nameOf(one));
  expect(app.problems).toEqual([]);
};
const start = async (options?: Parameters<typeof startApp>[0]) => {
  app = startApp({ ...options, owners });
  await look();
};
/** What a person sees, and what the phone has sent: one of them moves when a tap does something. */
const picture = () =>
  JSON.stringify([app.server.asked.length, app.drawn().flatMap((one) => (typeof one.type === "string" ? [[one.type, one.words, one.props["accessibilityState"]]] : []))]);
/**
 * A tap on the part that the phone draws, by the words on it. It fails when nothing happens, unless `nothing` says that
 * nothing may.
 */
const press = async (label: string, { nothing = false } = {}) => {
  const found = app.find(`button "${label}"`, (one) => isButton(one) && one.touchable && one.words === label);
  expect([label, (found.props["accessibilityState"] as { disabled?: boolean } | undefined)?.disabled === true]).toEqual([label, false]);
  usedControls.add(nameOf(found));
  const before = picture();
  found.props.onClick?.({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined });
  await look();
  expect([label, picture() === before]).toEqual([label, nothing]);
};
const field = (label: string) => app.find(`field "${label}"`, (one) => isField(one) && one.touchable && one.props["accessibilityLabel"] === label);
/** Typed or switched on the part that the phone draws: it fails when the field does not then hold something else. */
const enter = async (label: string, value: string | boolean) => {
  const found = field(label);
  expect([label, found.props["editable"] !== false && found.props["disabled"] !== true]).toEqual([label, true]);
  usedControls.add(nameOf(found));
  if (typeof value === "string") found.props.onChangeText?.(value);
  else found.props.onChange?.({ nativeEvent: { value }, persist: () => undefined });
  await look();
  expect([label, field(label).props["value"] === found.props["value"]]).toEqual([label, false]);
};
const type = (label: string, value: string) => enter(label, value);
const toggle = async (label: string) => {
  const findBox = () =>
    app.find(`checkbox "${label}"`, (one) => isButton(one) && one.touchable && one.props["accessibilityRole"] === "checkbox" && one.props["accessibilityLabel"] === label);
  const found = findBox();
  const before = (found.props["accessibilityState"] as { checked?: boolean } | undefined)?.checked;
  usedControls.add(nameOf(found));
  found.props.onClick?.({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined });
  await look();
  const after = (findBox().props["accessibilityState"] as { checked?: boolean } | undefined)?.checked;
  expect([label, after]).toEqual([label, !before]);
};
/** Each of a list of choices that one part draws, one after the other. */
const pressAll = async (owner: string, except: string[]) => {
  const labels = app.drawn().filter((one) => one.owner === owner && isButton(one) && !except.includes(one.words)).map((one) => one.words);
  for (const label of labels) await press(label);
};
const shows = (words: string) => expect(app.text()).toContain(words);
/** Block on a profile asks once (D-538): Go back sends nothing, red Block sends exactly one request after the guard. */
const blocks = () => app.server.asked.filter((line) => line === "POST /v1/blocks").length;
const blockOnProfile = async () => {
  const before = blocks();
  await press("Block");
  shows(BLOCK_CONFIRM_TEXT);
  expect(blocks()).toBe(before);
  await press("Go back");
  expect(app.text()).not.toContain(BLOCK_CONFIRM_TEXT);
  expect(blocks()).toBe(before);
  await press("Block");
  shows(BLOCK_CONFIRM_TEXT);
  expect(blocks()).toBe(before);
  await wait();
  await press("Block");
  expect(blocks()).toBe(before + 1);
};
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
  await press("Sign out on this phone");
  await press(STAY_SIGNED_IN);
  await press("English");
  await press("Music");
  await press("Save profile");
  await online();

  await press("Find friends");
  await press("Music");
  await press("Browse");
  await press("Show more");
  shows("slow_hare");
  await press("slow_hareYou both like music and speak EnglishEnglishMusic");
  await press("Back");
  await press("quiet_owlYou both like music and speak EnglishEnglishMusic");
  await press("Choose other words");
  await pressAll("ProfileScreen", ["Back", "Send friend request", "Choose other words", "Ask a question", renderIntro({ introPromptId: "hi_connect" })]);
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
  await press("Remove friend");
  shows("Remove calm_fox?");
  await press("Keep");
  shows("see you");
  await press("Report message");
  shows("About this message:");
  await wait(); // past the 500 ms Back tap guard added for F-T-048-577
  await press("Back");
  await press("Report");
  await press("Report");
  await press("Report");
  await type("What happened? (optional)", "they were rude");
  await pressAll("SafetyPanel", ["Report", "Send report", "Block"]);
  await press("Harassment");
  await wait();
  await press("Send report");
  shows("Thanks, we received your report.");
  const blocksBeforeChat = blocks();
  await press("Block");
  shows(BLOCK_CONFIRM_TEXT);
  expect(blocks()).toBe(blocksBeforeChat);
  await press("Go back");
  expect(app.text()).not.toContain(BLOCK_CONFIRM_TEXT);
  expect(blocks()).toBe(blocksBeforeChat);
  await press("Block");
  shows(BLOCK_CONFIRM_TEXT);
  expect(blocks()).toBe(blocksBeforeChat);
  await wait();
  await press("Block");
  expect(blocks()).toBe(blocksBeforeChat + 1);
  shows("No friends yet.");
});

it("removes a friend after asking", async () => {
  await start();
  await online();
  await press("calm_fox");
  await press("Remove friend");
  await wait();
  await press("Remove friend");
  shows("calm_fox is not your friend any more.");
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
  await press(DELETE_INSTEAD);
  await press(KEEP_ACCOUNT);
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
  await press(TRY_AGAIN, { nothing: true }); // the phone still can't be read: the same screen
  shows(STORAGE_READ_TEXT);
  app.lock();
  await press(MAKE_NEW_ACCOUNT);
  await press(TRY_AGAIN);
  await press(MAKE_NEW_ACCOUNT);
  await wait();
  await press(GIVE_UP);
  shows("Choose a handle");
});

it("starts without network, finds nobody, meets a failed search and sends a failed message again", async () => {
  await start({ offline: true });
  shows("Try again");
  await press("Sign out on this phone");
  await press(STAY_SIGNED_IN);
  app.server.offline = false;
  await press("Try again");
  await online();

  await press("Find friends");
  await press("Try again"); // the catalog did not come either
  await press("English");
  await press("English");
  await press("Music");
  app.server.broken = "GET /v1/discovery";
  await press("Browse");
  shows(messageFor(new ApiError("internal", 500)));
  app.server.broken = null;
  app.server.nobody = true;
  await press("Browse");
  shows(DISCOVERY_LABELS.empty);

  await press("Friends");
  await press("calm_fox");
  await type("Message", "are you there");
  app.server.broken = `POST /v1/friendships/${FRIENDSHIP}/messages`;
  await press("Send");
  shows(messageFor(new ApiError("internal", 500)));
  app.server.broken = null;
  await press("Send");
  expect(app.drawn().some((one) => one.words === "are you there")).toBe(true);
  expect(field("Message").props["value"]).toBe("");
  await press("Back");

  app.server.refusal = "suspended";
  await press("Requests");
  await press(DELETE_ENTRY);
  await press(KEEP_ACCOUNT);
  await press("Sign out");
  await wait();
  await press("Yes, sign out");
  shows("Choose a handle");
});

// F-T-052-289, 346: a call's screen goes away and nothing above draws again. What waits beneath to be said must still
// be drawn anew. Only the real React shows this: the screens here are the same elements as before.
it("draws what lies beneath a call again when the call's screen goes", async () => {
  let phase = "incomingRinging";
  let heard: () => void = () => undefined;
  const calls = { snapshot: () => ({ phase, overlay: true }) as never, subscribe: (next: () => void) => ((heard = next), () => undefined) };
  const beneath: boolean[] = [];
  const Line = () => (beneath.push(useContext(CoveredContext)()), null);
  const part = mount(React.createElement(Underneath, { calls: calls as never, children: React.createElement(Line) }));
  await part.pass();
  phase = "idle";
  heard();
  await part.pass();
  expect([beneath[0], beneath.at(-1), part.problems]).toEqual([true, false, []]);
  part.unmount();
  app = startApp(); // for the common end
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
  app.server.bios[OTHER] = "Tea and books";
  await press("Find friends");
  await press("Music");
  await press("Browse");
  shows("Tea and books");
  const bioLine = app.drawn().find((one) => one.props.numberOfLines === 2 && one.words === "Tea and books");
  expect(bioLine).toBeDefined();
  await press("quiet_owlYou both like music and speak EnglishEnglishMusicIn their own wordsTea and books");
  shows("Tea and books");
});

it("asks a question, hides voice_later, and lands in chat with the opener on top", async () => {
  await start();
  await online();
  await press("Find friends");
  await press("Music");
  await press("Browse");
  await press("quiet_owlYou both like music and speak EnglishEnglishMusic");
  expect(app.text()).not.toContain(renderIntro({ introPromptId: "voice_later" }));
  await press("Ask a question");
  await pressAll("ProfileScreen", ["Back", "Send friend request", "Ask a question", "Send this question"]);
  await press(renderIntro({ introPromptId: "ask_tea" }));
  await press("Send this question");
  shows("Friend request sent.");
  await press("Report");
  await pressAll("SafetyPanel", ["Report", "Send report", "Block"]);
  await press("Harassment");
  await wait();
  await press("Send report");
  shows("Thanks, we received your report.");
  await blockOnProfile();

  const questionReq = { ...app.server.requests[0]!, from: OTHER, introPromptId: "ask_tea" as const };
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

it("has pressed every button and typed into every field that it drew", () => {
  expect([...drawnControls].filter((one) => !usedControls.has(one)).sort()).toEqual([]);
  app = startApp(); // for the common end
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
