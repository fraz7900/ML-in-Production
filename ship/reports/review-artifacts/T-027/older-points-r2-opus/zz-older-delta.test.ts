/** T-027: removing a friend from the chat. */
import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";
import { AccessibilityInfo, BackHandler, Platform } from "react-native";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { ChatScreen } from "../src/screens/ChatScreen";
import { SignedInApp } from "../src/SignedInApp";
import { Underneath } from "../src/ui/Underneath";
import { EventBus } from "../src/events/bus";
import { finishSendingAsked, isKnownFriend, nextAskedReadSeq, rememberAsked, rememberFriend, startSendingAsked, wasAsked } from "../src/viewmodel/askedRequests";
import { MAX_LIST_ITEMS } from "../src/api/endpoints";
import { BLOCK_CONFIRM_TEXT } from "../src/ui/ReportPanel";
import { BLOCK_CHAT_TEXT, BLOCK_REPORT_FIRST_TEXT } from "../src/viewmodel/block";
import { errorText } from "../src/viewmodel/errorText";
import { DISCOVERY_LABELS } from "../src/viewmodel/labels";
import { CHAT_GONE_TEXT } from "../src/viewmodel/goneTexts";
import { SessionScope } from "../src/sync/sessionScope";
import { removalsOf } from "../src/viewmodel/unfriend";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeMessage, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const mockSockets: { onEvent: (event: object) => void; onStatus: (status: string) => void }[] = [];
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: (typeof mockSockets)[number]) => (mockSockets.push(options), () => undefined),
}));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const ORIGIN = "https://api.example.test";
const LIST = "GET /v1/friendships";
const REMOVE = `DELETE /v1/friendships/${FRIENDSHIP}`;
const SECOND = "fshp_GGGGGGGGGGGGGGGGGGGGGG";
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const OWL = { ...FOX, id: SECOND, friend: "acct_FFFFFFFFFFFFFFFFFFFFFF", friendHandle: "quiet_owl" };
const REMOVED = "calm_fox is not your friend any more.";
const UNKNOWN = "We don't know if calm_fox was removed. Please try again.";
const QUESTION = [
  "You won't be friends any more.",
  BLOCK_CHAT_TEXT,
  "We don't send calm_fox a message about it.",
  "You can become friends again later, with a new, empty chat.",
  BLOCK_REPORT_FIRST_TEXT,
];

let backs: (() => boolean)[] = [];
// One fake clock for the whole file: React's scheduler keeps the first one that it saw.
beforeAll(() => void jest.useFakeTimers());
beforeEach(() => {
  mockSockets.length = 0;
  backs = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, heard: () => boolean) => {
    backs.push(heard);
    return { remove: () => void (backs = backs.filter((one) => one !== heard)) };
  }) as never);
});
afterEach(() => void jest.restoreAllMocks());

function server() {
  const answers = new Map<string, () => Response | Promise<Response>>();
  const good = (line: string, body: unknown) => void answers.set(line, () => jsonResponse(body));
  const no = (line: string, status: number) => void answers.set(line, () => jsonResponse({ error: status === 404 ? "not_found" : "internal" }, status));
  const calls: { line: string; url: string; init: RequestInit }[] = [];
  good("GET /v1/me/profile", { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"], introPrompts: [] });
  good(LIST, { items: [FOX, OWL] });
  good(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  good(`GET /v1/friendships/${SECOND}/messages`, { items: [] });
  good("GET /v1/friend-requests", { items: [] });
  answers.set(REMOVE, () => new Response(null, { status: 204 }));
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGIN.length).split("?")[0]}`;
    calls.push({ line, url, init });
    return (await answers.get(line)?.()) ?? jsonResponse({ error: "internal" }, 500);
  }) as unknown as typeof fetch;
  /** The next answer to `line` waits until it is let go. */
  const held = (line: string, answer: () => Response) => {
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const before = answers.get(line)!;
    answers.set(line, () => {
      answers.set(line, before);
      return gate.then(answer);
    });
    return release;
  };
  const api = new ApiClient({ baseUrl: ORIGIN, getToken: () => null, onUnauthorized: () => undefined, fetchImpl });
  const sent = (line: string) => calls.filter((call) => call.line === line);
  return { api, good, no, held, sent };
}

type Shown = ReturnType<typeof mount>;
const EVENT = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };
/** What a finger or a screen reader can press under these words. */
const reachable = (shown: Shown, label: string) =>
  shown.drawn().filter((one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
const tap = (shown: Shown, label: string) => {
  const found = reachable(shown, label)[0] ?? shown.find(label, (one) => typeof one.props.onClick === "function" && one.words.includes(label));
  found.props.onClick!(EVENT);
};

async function app(withScope = false, prepare?: (s: ReturnType<typeof server>) => void) {
  const s = server();
  prepare?.(s);
  const session = sessionOf("A");
  const own = s.api.forSession(session.sessionToken);
  const scoped = jest.spyOn(s.api, "forSession").mockReturnValue(own);
  const scope = withScope ? new SessionScope({ api: own, bus: new EventBus() }) : undefined;
  const start = () => mount(React.createElement(SignedInApp, {
    api: s.api, session, wsOrigin: "wss://api.example.test", onSignOut: () => undefined, ...(scope === undefined ? {} : { scope }),
  }));
  let shown = start();
  await shown.pass(100);
  scoped.mockRestore();
  const buttons = (label: string) => reachable(shown, label);
  const press = async (label: string) => {
    tap(shown, label);
    await shown.pass(20);
  };
  const tab = async (label: string) => press(label);
  /** "Remove friend" under the chat, then the same words on the question, after a person's pause. */
  const remove = async () => {
    await press("Remove friend");
    await shown.pass(1000);
    await press("Remove friend");
  };
  const type = async (text: string) => {
    (shown.find("message field", ({ props }) => props.label === "Message" && typeof props.onChangeText === "function").props.onChangeText!)(text);
    await shown.pass(20);
  };
  const catchUp = async () => {
    mockSockets.at(-1)!.onEvent({ type: "block.applied", accountId: OWL.friend });
    await shown.pass(100);
  };
  const open = async (name = "calm_fox") => press(name);
  const text = () => shown.text();
  /** The signed-in screens are built again in the same sign-in (only with a scope). */
  const again = async () => {
    shown.unmount();
    shown = start();
    await shown.pass(100);
  };
  return { ...s, again, get shown() { return shown; }, buttons, press, tab, remove, type, catchUp, open, text, own, scope };
}


// Reviewer O, round 2 (delta) of app-older-points. Composed behind the harness of unfriend.test.ts by compose.py.
const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
const ok = () => new Response(null, { status: 204 });
type A = Awaited<ReturnType<typeof app>>;
const LINES = [
  { status: 429, error: "rate_limited" }, { status: 409, error: "not_friends" }, { status: 409, error: "not_accepted" }, { status: 409, error: "ring_expired" },
] as const;
const line = (at: number) => errorText(LINES[at % LINES.length]!.error as never);
const count = (text: string, words: string) => text.split(words).length - 1;
const sendHeld = async (a: A, at: number, good: boolean, kind = at) => {
  const one = LINES[kind % LINES.length]!;
  const go = a.held(POST, () => good
    ? jsonResponse(makeMessage(`m${at}`, `2026-12-27T00:00:${String(at % 60).padStart(2, "0")}.000Z`, ME))
    : jsonResponse({ error: one.error }, one.status));
  await a.type(`words ${at}`);
  await a.press("Send");
  return go;
};
const orders = (items: number[]): number[][] =>
  items.length < 2 ? [items] : items.flatMap((one) => orders(items.filter((other) => other !== one)).map((rest) => [one, ...rest]));

interface Said { kind: number; failures: number[] }
/** Written from the words of the brief, not from the code: a good send takes the line only if it was started after every failure since the line was last empty. */
const after = (shown: Said | null, one: { at: number; good: boolean }): Said | null => {
  if (!one.good) return { kind: one.at, failures: [...(shown?.failures ?? []), one.at] };
  return shown !== null && shown.failures.every((failure) => failure < one.at) ? null : shown;
};

describe("D1: seeded walks over sends, answers in the same moment, and the question", () => {
  const walk = async (seed: number) => {
    let state = seed * 7919 + 31;
    const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const dice = (sides: number) => Math.floor(random() * sides);
    const a = await app();
    await a.open();
    let possible: (Said | null)[] = [null];
    const out: { at: number; good: boolean; go: () => void }[] = [];
    let number = 0;
    let burst = 0;
    let oldNumber = 0; // what the code of round 1 remembered
    let oldWrong = 0;
    let cleared = 0;
    let together = 0;
    const story: string[] = [];
    for (let step = 0; step < 50; step += 1) {
      if (out.length === 0) burst = 3 + dice(3);
      const act = burst > 0 ? 0 : 1 + dice(9);
      if (burst > 0) burst -= 1;
      if (act < 2 && out.length < 6) {
        const good = dice(2) === 0;
        const at = number++;
        out.push({ at, good, go: await sendHeld(a, at, good) });
        story.push(`start ${at}${good ? "+" : "-"}`);
      } else if (act < 7 && out.length > 0) {
        const size = Math.min(out.length, dice(3) === 0 ? 2 + dice(2) : 1);
        const batch = Array.from({ length: size }, () => out.splice(dice(2) === 0 ? out.length - 1 : dice(out.length), 1)[0]!);
        for (const one of batch) one.go();
        const only = batch.length === 1 ? batch[0]! : null;
        if (only?.good && possible.length === 1 && after(possible[0]!, only) === null && possible[0] !== null && only.at <= oldNumber) oldWrong += 1;
        for (const one of batch) if (!one.good) oldNumber = Math.max(oldNumber, one.at);
        if (size > 1) together += 1;
        story.push(`settle ${batch.map((one) => `${one.at}${one.good ? "+" : "-"}`).join("&")}`);
        possible = possible.flatMap((shown) => orders(batch.map((_, at) => at)).map((order) => order.reduce<Said | null>((now, at) => after(now, batch[at]!), shown)));
        await a.shown.pass(50);
      } else if (act >= 7 && possible.some((shown) => shown !== null) && a.buttons("Remove friend").length === 1) {
        // The question is confirmed, the line goes, and the server refuses at once.
        a.held(REMOVE, () => jsonResponse({ error: "internal" }, 503))();
        await a.remove();
        await a.shown.pass(100);
        if (a.buttons("Send").length === 0) throw new Error(`no chat after the refusal: ${story.join(", ")}`);
        possible = [null];
        cleared += 1;
        story.push("question");
      }
      const text = a.text();
      const seen = LINES.map((_, at) => at).filter((at) => text.includes(line(at)));
      const fits = possible.filter((shown) => JSON.stringify(seen) === JSON.stringify(shown === null ? [] : [shown.kind % LINES.length]));
      if (fits.length === 0) { a.shown.unmount(); throw new Error(`seed ${seed}: seen ${seen} at ${story.join(", ")}`); }
      possible = fits;
    }
    a.shown.unmount();
    return { cleared, together, oldWrong };
  };
  it("120 walks", async () => {
    const wrong: string[] = [];
    let oldWrong = 0;
    let cleared = 0;
    let together = 0;
    for (let seed = 1; seed <= 120; seed += 1) {
      try {
        const one = await walk(seed);
        cleared += one.cleared;
        together += one.together;
        oldWrong += one.oldWrong;
      } catch (failure) {
        wrong.push((failure as Error).message.slice(0, 600));
      }
    }
    console.info("SEEN D1", "questions", cleared, "together", together, "old code wrong", oldWrong, "wrong", wrong.length, JSON.stringify(wrong.slice(0, 3)));
    expect(wrong).toEqual([]);
    expect(cleared).toBeGreaterThan(20);
    expect(together).toBeGreaterThan(50);
    expect(oldWrong).toBeGreaterThan(0);
  }, 400_000);
});

describe("D2: a send and a failure in the same moment", () => {
  it.each([[true, false], [false, true]])("first good %s, second good %s, both let go at once, both ways round", async (firstGood, secondGood) => {
    for (const turned of [false, true]) {
      const a = await app();
      await a.open();
      const one = await sendHeld(a, 0, firstGood);
      const two = await sendHeld(a, 1, secondGood);
      if (turned) { two(); one(); } else { one(); two(); }
      await a.shown.pass(50);
      const text = a.text();
      console.info("SEEN D2", firstGood, secondGood, turned, "line", text.includes(line(0)) || text.includes(line(1)));
      // 1 good, 2 fails: the line of 2 stands whichever was heard first.
      if (firstGood) expect(text).toContain(line(1));
      (await sendHeld(a, 2, true))();
      await a.shown.pass(50);
      for (const at of [0, 1]) expect(a.text()).not.toContain(line(at));
      a.shown.unmount();
    }
  });
});

describe("D3: the line beside the history's line", () => {
  it("the same words stand once, and the line of the send outlives a good history and goes with a later good send", async () => {
    const a = await app();
    a.good(HISTORY, { items: [] });
    a.held(HISTORY, () => jsonResponse({ error: "rate_limited" }, 429))();
    await a.open();
    expect(count(a.text(), line(0))).toBe(1);
    const early = await sendHeld(a, 9, true);
    (await sendHeld(a, 0, false))(); // the same words
    await a.shown.pass(50);
    expect(count(a.text(), line(0))).toBe(1);
    early();
    await a.shown.pass(50);
    expect(count(a.text(), line(0))).toBe(1);
    mockSockets.at(-1)!.onStatus("open"); // the history is read, well this time
    await a.shown.pass(200);
    expect(a.sent(HISTORY).length).toBeGreaterThan(1);
    expect(count(a.text(), line(0))).toBe(1); // the send's own, still
    (await sendHeld(a, 3, true))();
    await a.shown.pass(50);
    expect(count(a.text(), line(0))).toBe(0);
    a.shown.unmount();
  });
  it("two lines with different words stand together, and a good send takes only its own", async () => {
    const a = await app();
    a.no(HISTORY, 503);
    await a.open();
    (await sendHeld(a, 0, false))();
    await a.shown.pass(50);
    expect(a.text()).toContain(line(0));
    expect(a.text()).toContain(errorText("internal"));
    (await sendHeld(a, 1, true))();
    await a.shown.pass(50);
    expect(a.text()).not.toContain(line(0));
    expect(a.text()).toContain(errorText("internal"));
    a.shown.unmount();
  });
});

describe("D4: after a removal, a gone chat, screens built again", () => {
  it("a removal that fails: older sends that settle late keep their own order", async () => {
    const a = await app();
    await a.open();
    const good = await sendHeld(a, 0, true);
    const bad = await sendHeld(a, 1, false);
    const last = await sendHeld(a, 2, true);
    a.held(REMOVE, () => jsonResponse({ error: "internal" }, 503))();
    await a.remove();
    await a.shown.pass(100);
    bad();
    await a.shown.pass(50);
    expect(a.text()).toContain(line(1));
    good(); // started earlier
    await a.shown.pass(50);
    expect(a.text()).toContain(line(1));
    last(); // started later
    await a.shown.pass(50);
    expect(a.text()).not.toContain(line(1));
    a.shown.unmount();
  });
  it("gone with two sends out: neither answer says or shows anything", async () => {
    const a = await app();
    await a.open();
    (await sendHeld(a, 0, false))();
    await a.shown.pass(50);
    expect(a.text()).toContain(line(0));
    const one = await sendHeld(a, 1, false);
    const two = await sendHeld(a, 2, true);
    a.good(LIST, { items: [OWL] });
    await a.catchUp();
    expect(a.text()).toContain(CHAT_GONE_TEXT);
    one(); two();
    await a.shown.pass(100);
    for (const at of [0, 1]) expect(a.text()).not.toContain(line(at));
    expect(a.text()).not.toContain("hello m2");
    a.shown.unmount();
  });
  it("the screens are built again in the same sign-in: no old line, and late answers of the old screen change nothing", async () => {
    const a = await app(true);
    await a.open();
    (await sendHeld(a, 0, false))();
    const bad = await sendHeld(a, 1, false);
    const good = await sendHeld(a, 2, true);
    await a.shown.pass(50);
    expect(a.text()).toContain(line(0));
    await a.again();
    await a.open();
    expect(a.text()).not.toContain(line(0));
    (await sendHeld(a, 3, false))();
    await a.shown.pass(50);
    expect(a.text()).toContain(line(3));
    bad(); good();
    await a.shown.pass(50);
    expect(a.text()).toContain(line(3));
    expect(a.text()).not.toContain(line(1));
    (await sendHeld(a, 4, true))();
    await a.shown.pass(50);
    expect(a.text()).not.toContain(line(3));
    a.shown.unmount();
  });
  it("a send that is answered not_found reads the history again, and a good send started later takes the line", async () => {
    const a = await app();
    await a.open();
    const reads = a.sent(HISTORY).length;
    a.held(POST, () => jsonResponse({ error: "not_found" }, 404))();
    await a.type("words");
    await a.press("Send");
    await a.shown.pass(100);
    expect(a.sent(HISTORY)).toHaveLength(reads + 1);
    expect(a.text()).toContain(errorText("not_found"));
    (await sendHeld(a, 1, true))();
    await a.shown.pass(50);
    expect(a.text()).not.toContain(errorText("not_found"));
    a.shown.unmount();
  });
});

describe("D5: the refusal of an old app and silent reads", () => {
  const { LoaderStore } = require("../src/hooks/loaderStore") as typeof import("../src/hooks/loaderStore");
  const { ApiError } = require("../src/api/errors") as typeof import("../src/api/errors");
  const settle = async () => { for (let turn = 0; turn < 6; turn += 1) await Promise.resolve(); };
  const made = async () => {
    const out: { ok: (value: string) => void; no: (why: unknown) => void }[] = [];
    const store = new LoaderStore<string>(() => new Promise<string>((good, no) => void out.push({ ok: good, no })));
    store.reload(); out[0]!.no(new ApiError("client_too_old", 403)); await settle();
    store.set("live");
    const again = () => { const before = out.length; store.reloadRefused(); return out.length - before; };
    return { store, out, again };
  };
  it.each([["internal", 503], ["rate_limited", 429], ["client_too_old", 403], ["unauthorized", 401]])("a silent read that fails with %s leaves the history to be read again", async (code, status) => {
    const a = await made();
    a.store.reload({ silent: true }); a.out[1]!.no(new ApiError(code as never, status as number)); await settle();
    expect(a.store.getSnapshot()).toMatchObject({ data: "live", error: null, errorCode: null, loading: false });
    expect(a.again()).toBe(1);
  });
  it("a silent read that fails with no API answer does too; a silent good one and a silent not_found do not", async () => {
    const a = await made();
    a.store.reload({ silent: true }); a.out[1]!.no(new Error("network")); await settle();
    expect(a.again()).toBe(1);
    const b = await made();
    b.store.reload({ silent: true }); b.out[1]!.ok("read"); await settle();
    expect(b.again()).toBe(0);
    const c = await made();
    c.store.reload({ silent: true }); c.out[1]!.no(new ApiError("not_found", 404)); await settle();
    expect(c.again()).toBe(0);
    // Refused once more after that, it is asked again.
    c.store.reload(); c.out[2]!.no(new ApiError("client_too_old", 403)); await settle();
    expect(c.again()).toBe(1);
  });
  it("a silent not_found that another read overtakes decides nothing", async () => {
    const a = await made();
    a.store.reload({ silent: true }); a.store.reload({ silent: true });
    a.out[1]!.no(new ApiError("not_found", 404)); await settle();
    a.out[2]!.no(new ApiError("internal", 503)); await settle();
    expect(a.store.getSnapshot().errorCode).toBeNull();
    expect(a.again()).toBe(1);
  });
});
