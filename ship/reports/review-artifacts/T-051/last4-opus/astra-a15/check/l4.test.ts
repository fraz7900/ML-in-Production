// Review only (T-054 L4): what goes out, tiles, and what is drawn, with the real React.
import { mount, press, at, off, lines, buttons, flat, isButton, startApp, event, type Drawn, type App, type Reach } from "./hands";
import * as React from "react";
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { INTRO_PROMPTS } from "@yaarian/shared";
import { ProfileScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/screens/ProfileScreen";
import { ApiError } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/api/errors";
import { colours } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/ui/theme";
import { book, shot } from "./shot";

const who = { accountId: "acct_FFFFFFFFFFFFFFFFFFFFFF" as never, handle: "quiet_owl", languages: ["ur", "en"], interests: ["music"], bio: "I miss the sea" };
type Own = { languages: string[]; interests: string[] };
const OWN: Own = { languages: ["en"], interests: ["music"] };
const HELLO = INTRO_PROMPTS.hi_connect.text;
const SONG = INTRO_PROMPTS.ask_song.text;
const ASK = "Send this question";
const HI = "Send friend request";
const c = colours.light;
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
const el = React.createElement as (...args: unknown[]) => React.ReactElement;
let app: Reach & { unmount: () => void; problems: string[]; text: () => string };
let give: (own: Own | null) => void;
const open = async (first: Own | null = OWN) => {
  const Holder = () => {
    const [own, setOwn] = React.useState<Own | null>(first);
    give = setOwn;
    return el(ProfileScreen, { api, profile: who, own, onBack: () => undefined });
  };
  app = mount(el(Holder));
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
/** The words between "You will send:" and the next thing to tap, and the filled buttons. */
const above = () => {
  const all = lines(app);
  const at = all.indexOf("You will send:");
  return at < 0 ? null : all[at + 1];
};
const filled = () => buttons(app).filter((b) => [c.action, c.tint].includes(flat(b.props.style).backgroundColor as string) && /^Send/.test(b.words));

it("Q1: every state of the profile has one filled button, and it sends the words above it or nothing", async () => {
  await open();
  const tapFilled = async () => {
    const all = filled();
    expect(all).toHaveLength(1);
    const words = above();
    const before = sent.length;
    if (off(all[0]!)) return void expect(words).toBeNull();
    await press(app, all[0]!.words);
    expect(sent).toHaveLength(before + 1);
    const said = sent.at(-1)! as { introPromptId: keyof typeof INTRO_PROMPTS; introLanguage?: string; introInterest?: string };
    const text = INTRO_PROMPTS[said.introPromptId].text;
    if (!text.includes("{")) expect(text).toBe(words);
    else expect(words!.startsWith(text.split("{")[0]!)).toBe(true);
  };
  await tapFilled();
  // Each other hello.
  await press(app, "Choose other words");
  const hellos = buttons(app).filter((b) => flat(b.props.style).borderRadius === 24).map((b) => b.words);
  console.info("hellos", hellos.length);
  for (const one of hellos) {
    await press(app, one, 0);
    expect(above()).toBe(one);
    await tapFilled();
  }
  // Each question. After a question is sent the questions close, so they are opened again.
  await press(app, "Ask a question");
  const questions = buttons(app).filter((b) => flat(b.props.style).borderRadius === 24).map((b) => b.words);
  console.info("questions", questions.length);
  await tapFilled(); // none yet chosen: off
  for (const one of questions) {
    await press(app, one);
    expect(above()).toBe(one);
    expect(app.text()).not.toContain(HI);
    await tapFilled();
    expect(app.text()).toContain(HI);
    await press(app, "Ask a question");
  }
});

it("Q1: own profile changes: the chosen hello falls away, the first takes its place", async () => {
  await open();
  await press(app, "Choose other words");
  await press(app, "We both speak English!");
  give({ languages: ["hi"], interests: ["chess"] });
  await app.pass();
  expect(above()).toBe(HELLO);
  await press(app, HI);
  expect(sent.at(-1)).toMatchObject({ introPromptId: "hi_connect" });
  give(null);
  await app.pass();
  expect(above()).toBe(HELLO);
});

it("Q1: a failed question stays, and goes again; the hello is not offered", async () => {
  await open();
  await press(app, "Ask a question");
  await press(app, SONG);
  fail = new ApiError("internal", 500);
  await press(app, ASK);
  expect(above()).toBe(SONG);
  fail = null;
  await press(app, ASK);
  expect(sent.map((one) => one.introPromptId)).toEqual(["ask_song", "ask_song"]);
});

it("FOURTH TAP: a tap that comes right after the answer to a sent question", async () => {
  await open();
  await press(app, "Ask a question");
  await press(app, SONG);
  await press(app, ASK);
  const now = filled()[0]!;
  console.info("after a sent question:", now.words, "off", off(now), "above", above());
  fail = new ApiError("conflict" as never, 409);
  await press(app, now.words);
  console.info("sent", JSON.stringify(sent), lines(app).slice(-6).join(" | "));
});

it("WHILE SENDING: another chip may be tapped, and the words above change though others are on their way", async () => {
  await open();
  await press(app, "Choose other words");
  let free: () => void = () => undefined;
  hold = new Promise((done) => (free = done));
  await press(app, HI);
  await press(app, "We both speak English!");
  console.info("on its way", sent.map((one) => one.introPromptId), "above", above());
  free();
  await app.pass();
  console.info("then", lines(app).filter((one) => /sent/.test(one)), "above", above());
});

it("ORDER: circle, name, common line, chips, bio, preview, button, list; where the answer stands", async () => {
  await open();
  await press(app, "Choose other words");
  await press(app, HI);
  const all = lines(app);
  console.info(all.map((one, i) => `${i} ${one}`).join("\n"));
  const opened = app.drawn().filter(isButton).map((one) => JSON.stringify([one.words.slice(0, 25), one.props.accessibilityState]));
  console.info(opened.slice(0, 5).join("\n"));
});

const around = (drawn: readonly Drawn[], given: Drawn) => {
  const index = drawn.findIndex((it) => it.props === given.props && it.type === given.type);
  return drawn.slice(0, index + 1).reverse().find((up) => typeof up.type === "string" && flat(up.props.style).backgroundColor === c.tile)!;
};
it("TILES: the ground of a friend and of a result is the thing that takes the finger; one stop, one role", async () => {
  const real: App = startApp();
  app = real;
  await real.pass();
  await real.online();
  const friend = buttons(real).find((b) => b.words.includes("calm_fox"))!;
  const f = around(real.drawn(), friend);
  await press(real, "Find friends");
  await press(real, "Music");
  await press(real, "Browse");
  const found = buttons(real).find((b) => b.words.startsWith("quiet_owl"))!;
  const s = around(real.drawn(), found);
  for (const [name, one] of [["friend", f], ["search", s]] as const) {
    const drawn = real.drawn(true);
    const start = drawn.findIndex((it) => it.props === one.props);
    const inside: Drawn[] = [];
    if (start >= 0) for (const it of drawn.slice(start + 1)) if ((it.depth ?? 0) > (one.depth ?? 0)) inside.push(it); else break;
    console.info(name, "tap", typeof one.props.onClick, "role", one.props.accessibilityRole, "accessible", one.props.accessible, "label", one.props.accessibilityLabel, JSON.stringify(flat(one.props.style)), "stops inside:", inside.filter((it) => typeof it.type === "string" && (it.props.accessible === true || typeof it.props.onClick === "function")).length);
    expect(typeof one.props.onClick).toBe("function");
  }
  // Two fingers at once on two people.
  const results = buttons(real).filter((b) => /You both/.test(b.words));
  console.info("results", results.length);
  results[0]!.props.onClick?.(event);
  results[1]?.props.onClick?.(event);
  await real.pass();
  console.info(lines(real).slice(0, 4).join(" | "));
});

it("MESSAGE: the field at 1, 5 and 12 lines, once and twice the size, as pages", async () => {
  const real: App = startApp();
  app = real;
  await real.pass();
  await real.online();
  await press(real, "Ccalm_fox").catch(async () => press(real, "calm_fox"));
  const field = () => real.drawn().find((one) => typeof one.type === "string" && one.props.accessibilityLabel === "Message")!;
  const views: [string, Drawn[]][] = [];
  for (const n of [1, 5, 12]) {
    field().props.onChangeText?.(Array.from({ length: n }, (_, i) => `Line ${i + 1}`).join("\n"));
    await real.pass();
    views.push([`message-${n}-lines`, real.drawn(true)]);
  }
  mkdirSync(join(__dirname, "pages"), { recursive: true });
  writeFileSync(join(__dirname, "pages", "message.html"), book([1, 1.3, 2].flatMap((scale) => views.map(([name, drawn]) => ({ name: `${name}@360x${scale}`, html: shot(drawn, scale), width: 360, page: c.page, text: c.text })))));
});
