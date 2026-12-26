/** T-052 A7b1 (F-T-052-252): what is shown of another person is read again, and goes when that person is gone. */
import * as React from "react";
import { AppState } from "react-native";

import { ApiClient } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import { ChatScreen } from "../src/screens/ChatScreen";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { SignedInApp } from "../src/SignedInApp";
import { Button, Chip, Field, Notice, Screen } from "../src/ui/kit";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { ReportWords } from "../src/ui/ReportWords";
import { SaidError } from "../src/ui/SaidError";
import { CHAT_GONE_REPORT_TEXT, CHAT_GONE_TEXT, PROFILE_GONE_REPORT_TEXT, PROFILE_GONE_TEXT } from "../src/viewmodel/goneTexts";
import { FRIEND, FRIENDSHIP, ME, jsonResponse, makeMessage, makeRequest } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/ui/useSpoken", () => ({ useSpoken: () => undefined }));
const mockSockets: { onStatus: (status: string) => void }[] = [];
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onStatus: (status: string) => void }) => (mockSockets.push(options), () => undefined),
}));

interface Props {
  children?: unknown;
  label?: string;
  text?: string | null;
  title?: string;
  value?: string;
  accessibilityLabel?: string;
  accessibilityRole?: string;
  onPress?: () => void;
  onBack?: () => void;
  onChangeText?: (text: string) => void;
}
type Element = React.ReactElement<Props>;

/** The components that run; every other element stays as it was drawn. */
const RUNS: unknown[] = [SignedInApp, ChatScreen, FriendsScreen, RequestsScreen, DiscoveryScreen, ProfileScreen, SafetyPanel, SaidError];

/** The shim over a whole tree: each component of `RUNS` keeps its state at its place and is unmounted when it goes. */
function tree(root: Element) {
  const mounts = new Map<string, { props: object; mount: ReturnType<typeof mountShimmed<object, unknown>> }>();
  let drawn: Element[] = [];
  const render = (): void => {
    const seen = new Set<string>();
    const walk = (node: unknown, path: string): Element[] => {
      if (Array.isArray(node)) return node.flatMap((item, index) => walk(item, `${path}.${index}`));
      if (!React.isValidElement(node)) return typeof node === "string" ? [React.createElement("text", { text: node }) as Element] : [];
      const element = node as Element;
      if (!RUNS.includes(element.type)) return [element, ...walk(element.props.children, path)];
      const type = element.type as (props: object) => unknown;
      const at = `${path}/${type.name}:${element.key ?? ""}`;
      let entry = mounts.get(at);
      if (entry === undefined) {
        const props = {};
        entry = { props, mount: mountShimmed(type as (props: object) => unknown, props, { followDeps: true }) };
        mounts.set(at, entry);
      }
      for (const key of Object.keys(entry.props)) delete (entry.props as Record<string, unknown>)[key];
      Object.assign(entry.props, element.props);
      seen.add(at);
      return [element, ...walk(entry.mount.render(), at)];
    };
    drawn = walk(root, "");
    for (const [at, entry] of mounts) {
      if (seen.has(at)) continue;
      entry.mount.unmount();
      mounts.delete(at);
    }
  };
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 4; turn += 1) {
      render();
      await flush();
    }
    render();
  };
  return { settle, all: () => drawn };
}

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const FRIENDS = "GET /v1/friendships";
const MESSAGES = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const REQUESTS = "GET /v1/friend-requests";
const DISCOVERY = "GET /v1/discovery";
const PROFILE = `GET /v1/profiles/${FRIEND}`;
const CARD = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };

let fronts: ((state: string) => void)[] = [];
/** Longer than a refresh waits for others to join it, and for the connection after a return (T-052 A7f). */
const JOINED = 10_000;
const later = async (ms: number) => void (await jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
  fronts = [];
  mockSockets.length = 0;
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (state: string) => void) => {
    fronts.push(heard);
    return { remove: () => void (fronts = fronts.filter((one) => one !== heard)) };
  }) as never);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** `scoped`: with the session's scope, so that the card of a practice call and its report panel are there. */
async function app(scoped = false) {
  const answers = new Map<string, () => Response>();
  const good = (line: string, body: unknown) => void answers.set(line, () => jsonResponse(body));
  const no = (line: string, status: number, error: string) => void answers.set(line, () => jsonResponse({ error }, status));
  const sent: string[] = [];
  const done = (line: string) => void answers.set(line, () => new Response(null, { status: 204 }));
  good("GET /v1/me/profile", { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"], introPrompts: [] });
  good(FRIENDS, { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
  good(MESSAGES, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  good(REQUESTS, { items: [] });
  good(DISCOVERY, { items: [CARD], nextCursor: null });
  good(PROFILE, CARD);
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length).split("?")[0]}`;
    sent.push(line);
    return answers.get(line)?.() ?? jsonResponse({ error: "internal" }, 500);
  }) as unknown as typeof fetch;
  const api = new ApiClient({ baseUrl: ORIGINS.http, getToken: () => null, onUnauthorized: () => undefined, fetchImpl });
  const scope = scoped ? { scope: new SessionScope({ api: api.forSession(sessionOf("A").sessionToken), bus: new EventBus() }) } : {};
  const t = tree(React.createElement(SignedInApp, { api, session: sessionOf("A"), wsOrigin: ORIGINS.ws, onSignOut: () => undefined, ...scope }) as never);
  await t.settle();

  const of = (type: unknown) => t.all().filter((element) => element.type === type);
  const said = () => t.all().flatMap(({ props }) => [props.text, props.title, props.label, props.value]).filter((one) => typeof one === "string").join("\n");
  const press = async (label: string) => {
    const button = t.all().find(({ props }) => props.label === label && typeof props.onPress === "function") ?? of(Button).find(({ props }) => props.label === label) ?? of(Chip).find(({ props }) => props.label === label);
    const row = t.all().find((element) => element.props.accessibilityRole === "button" && JSON.stringify(element.props.children).includes(label));
    const found = button ?? row;
    if (found === undefined) throw new Error(`no "${label}" in: ${said()}`);
    found.props.onPress!();
    await t.settle();
  };
  const reconnect = async () => {
    mockSockets.at(-1)!.onStatus("closed");
    mockSockets.at(-1)!.onStatus("open");
    await later(JOINED);
    await t.settle();
  };
  const front = async () => {
    for (const heard of [...fronts]) heard("active");
    await later(JOINED);
    await t.settle();
  };
  /** The next answer to `line` waits until it is let go, and is then what `body` and `status` say. */
  const held = (line: string, body: unknown, status = 200) => {
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const before = answers.get(line)!;
    answers.set(line, () => {
      answers.set(line, before);
      return gate.then(() => jsonResponse(body, status)) as never;
    });
    return async () => {
      release();
      await t.settle();
    };
  };
  /** The other person deletes the account, as the server then answers (deletion.ts: as after a block). */
  const gone = () => {
    good(FRIENDS, { items: [] });
    good(REQUESTS, { items: [] });
    good(DISCOVERY, { items: [], nextCursor: null });
    no(MESSAGES, 404, "not_found");
    no(PROFILE, 404, "not_found");
  };
  const type = async (label: string, text: string) => {
    of(Field).find(({ props }) => props.label === label)!.props.onChangeText!(text);
    await t.settle();
  };
  const back = async () => {
    of(Screen).at(-1)!.props.onBack!();
    await t.settle();
  };
  const notices = () => of(Notice).map(({ props }) => props.text);
  return { t, held, good, no, done, sent,said, press, reconnect, front, gone, type, back, notices, of };
}
type App = Awaited<ReturnType<typeof app>>;

const openChat = async (a: App) => {
  await a.press("calm_fox");
  expect(a.said()).toContain("hello abc");
};

describe.each(["reconnect", "front"] as const)("an open chat, after a %s", (trigger) => {
  it("closes when the friendship is gone, with the messages, the name and the draft", async () => {
    const a = await app();
    await openChat(a);
    await a.type("Message", "half a sentence");
    a.gone();
    await a[trigger]();
    expect(a.of(ChatScreen)).toEqual([]);
    expect(a.of(FriendsScreen)).toHaveLength(1);
    expect(a.notices()).toContain(CHAT_GONE_TEXT);
    for (const left of ["hello abc", "calm_fox", "half a sentence"]) expect(a.said()).not.toContain(left);
    await a.press("Settings");
    await a.press("Friends");
    expect(a.notices()).not.toContain(CHAT_GONE_TEXT);
  });
});

describe("an open chat", () => {
  it("closes on either sign alone: not in the list, or 404 for the messages", async () => {
    const list = await app();
    await openChat(list);
    list.good(FRIENDS, { items: [] });
    list.no(MESSAGES, 500, "internal");
    await list.reconnect();
    expect(list.notices()).toContain(CHAT_GONE_TEXT);

    const messages = await app();
    await openChat(messages);
    messages.no(FRIENDS, 500, "internal");
    messages.no(MESSAGES, 404, "not_found");
    await messages.reconnect();
    expect(messages.notices()).toContain(CHAT_GONE_TEXT);
    expect(messages.said()).not.toContain("calm_fox");
  });

  it("closes nothing when the reads fail", async () => {
    const a = await app();
    await openChat(a);
    await a.type("Message", "half a sentence");
    a.no(FRIENDS, 503, "internal");
    a.no(MESSAGES, 503, "internal");
    await a.reconnect();
    await a.front();
    expect(a.of(ChatScreen)).toHaveLength(1);
    for (const kept of ["hello abc", "half a sentence"]) expect(a.said()).toContain(kept);
  });

  it("keeps a report that is being written sendable, without the messages, until Back", async () => {
    const a = await app();
    await openChat(a);
    await a.press("Report message");
    a.gone();
    await a.reconnect();
    expect(a.notices()).toContain(CHAT_GONE_REPORT_TEXT);
    expect(a.said()).not.toContain("calm_fox");
    expect(a.said()).toContain("About this message:");
    expect(a.said()).toContain("hello abc");
    a.good("POST /v1/reports", {});
    await a.press("Harassment");
    await jest.advanceTimersByTimeAsync(600);
    await a.press("Send report");
    expect(a.sent).toContain("POST /v1/reports");
    await a.back();
    expect(a.of(FriendsScreen)).toHaveLength(1);
    expect(a.notices()).not.toContain(CHAT_GONE_REPORT_TEXT);
  });

  it("the list of friends is read again too", async () => {
    const a = await app();
    a.gone();
    await a.front();
    expect(a.said()).not.toContain("calm_fox");
  });
});

describe("A7d: a report with words in it, its form closed, when the person goes", () => {
  const places = [
    { place: "chat", open: openChat, text: CHAT_GONE_REPORT_TEXT, closed: FriendsScreen },
    {
      place: "profile",
      open: async (a: App) => {
        for (const label of ["Find friends", "Music", "Browse", "calm_fox"]) await a.press(label);
      },
      text: PROFILE_GONE_REPORT_TEXT,
      closed: DiscoveryScreen,
    },
  ];
  const write = async (a: App, words: string) => {
    (a.of(ReportWords)[0]!.props as unknown as { onChange: (next: string) => void }).onChange(words);
    await a.t.settle();
  };

  describe.each(places)("on a $place", ({ open, text, closed }) => {
    const started = async () => {
      const a = await app(true);
      await open(a);
      await a.press("Report");
    await jest.advanceTimersByTimeAsync(600);
      await write(a, "they insulted me");
      return a;
    };

    it("the view stays, and the words can be opened again", async () => {
      const a = await started();
      await a.press("Report");
    await jest.advanceTimersByTimeAsync(600); // the form is closed
      a.gone();
      await a.reconnect();
      expect(a.notices()).toContain(text);
      await a.press("Report");
    await jest.advanceTimersByTimeAsync(600);
      expect((a.of(ReportWords)[0]!.props as { value?: string }).value).toBe("they insulted me");
    });

    it.each(["sent", "deleted"] as const)("once the words are %s, it closes as usual", async (how) => {
      const a = await started();
      if (how === "sent") {
        a.done("POST /v1/reports");
        await a.press("Harassment");
        await a.press("Send report");
      } else {
        await write(a, "");
        await a.press("Report");
    await jest.advanceTimersByTimeAsync(600);
      }
      a.gone();
      await a.reconnect();
      expect(a.of(closed)).toHaveLength(1);
      expect(a.notices()).not.toContain(text);
    });
  });
});

describe("A7c: what A7b1's own list left without a test", () => {
  it("a message that gets a 404 reads the history again, and the chat closes", async () => {
    const a = await app();
    await openChat(a);
    await a.type("Message", "are you there");
    a.gone();
    a.no(`POST /v1/friendships/${FRIENDSHIP}/messages`, 404, "not_found");
    await a.press("Send");
    expect(a.notices()).toContain(CHAT_GONE_TEXT);
  });

  it("of two pages of search results nothing is read again, and they stay (A7h, D-533)", async () => {
    const a = await app();
    await a.press("Find friends");
    await a.press("Music");
    a.good(DISCOVERY, { items: [CARD], nextCursor: "page2" });
    await a.press("Browse");
    await a.press("Show more");
    const before = a.sent.filter((line) => line === DISCOVERY).length;
    a.good(DISCOVERY, { items: [], nextCursor: "page2" });
    await a.front();
    await a.reconnect();
    expect(a.sent.filter((line) => line === DISCOVERY).length - before).toBe(0);
    expect(a.said()).toContain("calm_fox");
  });

  it("the name on the card's report panel goes with the person", async () => {
    const a = await app(true);
    const reporting = () => a.of(PracticeLayer)[0]!.props as unknown as { reporting: { open: object | null; set: (next: object) => void } };
    reporting().reporting.set({ accountId: FRIEND, name: "calm_fox", requestId: "req" });
    await a.t.settle();
    a.gone();
    await a.reconnect();
    expect(reporting().reporting.open).toMatchObject({ accountId: FRIEND, name: null });
  });
});

describe("the other screens with another person on them", () => {
  it("Requests: a request that was held and is not there any more goes", async () => {
    const a = await app();
    a.good(REQUESTS, { items: [makeRequest()] });
    await a.press("Requests");
    expect(a.of(RequestsScreen)).toHaveLength(1);
    expect(a.t.all().some((el) => typeof el.props.accessibilityLabel === "string" && el.props.accessibilityLabel.startsWith("From "))).toBe(true);
    a.gone();
    await a.reconnect();
    expect(a.t.all().some((el) => typeof el.props.accessibilityLabel === "string" && el.props.accessibilityLabel.startsWith("From "))).toBe(false);
  });

  const openProfile = async (a: App) => {
    await a.press("Find friends");
    await a.press("Music");
    await a.press("Browse");
    await a.press("calm_fox");
    expect(a.of(ProfileScreen)).toHaveLength(1);
  };

  it("an open profile closes, and the card leaves the list", async () => {
    const a = await app();
    await openProfile(a);
    a.gone();
    await a.reconnect();
    expect(a.of(ProfileScreen)).toEqual([]);
    expect(a.notices()).toContain(PROFILE_GONE_TEXT);
    expect(a.said()).not.toContain("calm_fox");
  });

  it("the list of search results is read again", async () => {
    const a = await app();
    await a.press("Find friends");
    await a.press("Music");
    await a.press("Browse");
    a.gone();
    await a.front();
    expect(a.said()).not.toContain("calm_fox");
  });

  it("a failed read closes no profile", async () => {
    const a = await app();
    await openProfile(a);
    a.no(PROFILE, 503, "internal");
    a.no(DISCOVERY, 503, "internal");
    await a.reconnect();
    expect(a.of(ProfileScreen)).toHaveLength(1);
    expect(a.said()).toContain("calm_fox");
  });

  it("a profile with a report being written stays for the report, without the name", async () => {
    const a = await app();
    await openProfile(a);
    await a.press("Report");
    await jest.advanceTimersByTimeAsync(600);
    a.gone();
    await a.reconnect();
    expect(a.notices()).toContain(PROFILE_GONE_REPORT_TEXT);
    expect(a.said()).not.toContain("calm_fox");
    a.good("POST /v1/reports", {});
    await a.press("Harassment");
    await jest.advanceTimersByTimeAsync(600);
    await a.press("Send report");
    expect(a.sent).toContain("POST /v1/reports");
    await a.back();
    expect(a.of(ProfileScreen)).toEqual([]);
  });
});

describe("A7f: the order of readings, one refresh, and two promises of A7b1", () => {
  const search = async (a: App) => {
    for (const label of ["Find friends", "Music", "Browse"]) await a.press(label);
  };
  const count = (a: App, line: string) => a.sent.filter((one) => one === line).length;
  const hear = async (a: App, status: string) => {
    mockSockets.at(-1)!.onStatus(status);
    await a.t.settle();
  };
  const active = async (a: App) => {
    for (const heard of [...fronts]) heard("active");
    await a.t.settle();
  };

  it("287: an older 404 of a profile that comes last closes nothing", async () => {
    const a = await app();
    await search(a);
    await a.press("calm_fox");
    const old = a.held(PROFILE, { error: "not_found" }, 404);
    await a.reconnect();
    await a.reconnect();
    await old();
    expect(a.of(ProfileScreen)).toHaveLength(1);
  });

  it("287: an older list of results that comes last brings nobody back", async () => {
    const a = await app();
    await search(a);
    const old = a.held(DISCOVERY, { items: [CARD], nextCursor: null });
    await a.reconnect();
    a.gone();
    await a.reconnect();
    await old();
    expect(a.said()).not.toContain("calm_fox");
  });

  it("288: a late 404 of a profile that was left says nothing", async () => {
    const a = await app();
    await search(a);
    await a.press("calm_fox");
    const late = a.held(PROFILE, { error: "not_found" }, 404);
    await a.reconnect();
    await a.back();
    await late();
    expect(a.notices()).not.toContain(PROFILE_GONE_TEXT);
  });

  it("533: a return reads friends and the open chat at once, and once more when the connection opens after it", async () => {
    const a = await app();
    await openChat(a);
    await hear(a, "open");
    await later(JOINED);
    const before = [count(a, FRIENDS), count(a, MESSAGES)];
    const since = () => [count(a, FRIENDS) - before[0]!, count(a, MESSAGES) - before[1]!];
    await hear(a, "closed");
    await active(a);
    expect(since()).toEqual([1, 1]);
    await later(4_000);
    expect(since()).toEqual([1, 1]);
    await hear(a, "open");
    await later(JOINED);
    expect(since()).toEqual([2, 2]);
  });

  it("533: with the connection open a return reads them once, and what can wait 2 s later", async () => {
    // The phone's clock in these tests is the simulated one: React Native's stand-in keeps the real one.
    jest.spyOn(performance, "now").mockImplementation(() => Date.now());
    const a = await app();
    await search(a);
    await a.press("calm_fox");
    await hear(a, "open");
    await later(JOINED);
    const before = [count(a, FRIENDS), count(a, PROFILE)];
    const since = () => [count(a, FRIENDS) - before[0]!, count(a, PROFILE) - before[1]!];
    await active(a);
    expect(since()).toEqual([1, 0]);
    await later(JOINED);
    await a.t.settle();
    expect(since()).toEqual([1, 1]);
  });

  it("533: a card of somebody who is gone answers with the sentence when it is tapped", async () => {
    const a = await app();
    await search(a);
    a.gone();
    await a.press("calm_fox");
    expect(a.of(ProfileScreen)).toEqual([]);
    expect(a.notices()).toContain(PROFILE_GONE_TEXT);
    expect(a.said()).not.toContain("calm_fox");
  });

  it("287: a reading that a next page has overtaken takes nothing away", async () => {
    const a = await app();
    a.good(DISCOVERY, { items: [CARD], nextCursor: "page2" });
    await search(a);
    const reading = a.held(DISCOVERY, { items: [CARD], nextCursor: "page2" });
    await a.reconnect();
    a.good(DISCOVERY, { items: [{ ...CARD, accountId: ME, handle: "second_page" }], nextCursor: null });
    await a.press("Show more");
    await reading();
    expect(a.said()).toContain("second_page");
  });

  it("336: a next page that failed holds no later reading back", async () => {
    const a = await app();
    a.good(DISCOVERY, { items: [CARD], nextCursor: "page2" });
    await search(a);
    a.no(DISCOVERY, 503, "internal");
    await a.press("Show more");
    a.gone();
    await a.reconnect();
    expect(a.said()).not.toContain("calm_fox");
  });

  it("336: nothing is read over a next page that is under way", async () => {
    const a = await app();
    a.good(DISCOVERY, { items: [CARD], nextCursor: "page2" });
    await search(a);
    const next = a.held(DISCOVERY, { items: [{ ...CARD, accountId: ME, handle: "second_page" }], nextCursor: null });
    await a.press("Show more");
    const before = count(a, DISCOVERY);
    await a.reconnect();
    expect(count(a, DISCOVERY) - before).toBe(0);
    await next();
    for (const handle of ["calm_fox", "second_page"]) expect(a.said()).toContain(handle);
  });

  it("290: without a connection a return still reads, after a while", async () => {
    const a = await app();
    const before = count(a, FRIENDS);
    await a.front();
    expect(count(a, FRIENDS) - before).toBe(1);
  });

  it("287: the name on the card's report panel is not taken by an older 404", async () => {
    const a = await app(true);
    const reporting = () => a.of(PracticeLayer)[0]!.props as unknown as { reporting: { open: object | null; set: (next: object) => void } };
    reporting().reporting.set({ accountId: FRIEND, name: "calm_fox", requestId: "req" });
    await a.t.settle();
    const old = a.held(PROFILE, { error: "not_found" }, 404);
    await a.reconnect();
    await a.reconnect();
    await old();
    expect(reporting().reporting.open).toMatchObject({ name: "calm_fox" });
  });

  it("287: a next page that lands during a reading stays", async () => {
    const a = await app();
    a.good(DISCOVERY, { items: [CARD], nextCursor: "page2" });
    await search(a);
    const next = a.held(DISCOVERY, { items: [{ ...CARD, accountId: ME, handle: "second_page" }], nextCursor: null });
    await a.press("Show more");
    const reading = a.held(DISCOVERY, { items: [CARD], nextCursor: "page2" });
    await a.reconnect();
    await next();
    await reading();
    expect(a.said()).toContain("second_page");
  });

  it("337: a return just after the connection opened still reads the friends, once", async () => {
    const a = await app();
    await hear(a, "open");
    const before = count(a, FRIENDS);
    await later(1_000);
    await active(a);
    await later(JOINED);
    expect(count(a, FRIENDS) - before).toBe(1);
  });

  it("302 c5: a full list without the friend closes no chat", async () => {
    const a = await app();
    await openChat(a);
    const other = (index: number) => ({ id: `fshp_${String(index).padStart(22, "D")}`, friend: ME, friendHandle: `other_${index}`, since: "2026-12-01T10:00:00.000Z" });
    a.good(FRIENDS, { items: Array.from({ length: 200 }, (_, index) => other(index)) });
    await a.reconnect();
    expect(a.of(ChatScreen)).toHaveLength(1);
  });

  it("302 c6: the report's panel of a person who is gone has no name", async () => {
    const a = await app();
    await openChat(a);
    await a.press("Report");
    await jest.advanceTimersByTimeAsync(600);
    a.gone();
    await a.reconnect();
    expect(a.of(SafetyPanel).map(({ props }) => (props as { name?: string | null }).name)).toEqual([null]);
  });
});
