// Review only, A7b1 with the repair of 286 (FAULT=fix): single cases. A red case is a finding or a question.
import { AccountId } from "@yaarian/shared";

import { app, fakes, unfake, press, pressBack, turn, FRIEND, no, jsonResponse, deferred, said, type App, type Screen } from "./app";
import { FRIENDSHIP, makeMessage } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { CHAT_GONE_REPORT_TEXT, CHAT_GONE_TEXT, PROFILE_GONE_TEXT } from "../../projects/yaarian/apps/mobile/src/viewmodel/goneTexts";
import { safetyOutboxFor } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";

beforeEach(() => fakes());
afterEach(() => unfake());

const LIST = "GET /v1/friendships";
const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const PROFILE_LINE = `GET /v1/profiles/${FRIEND}`;
const CARD = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
const friend = (n: number) => ({ id: `fshp_${String(n).padStart(22, "A")}`, friend: AccountId.parse(`acct_${String(n).padStart(22, "A")}`), friendHandle: `other_${n}`, since: "2026-12-01T10:00:00.000Z" });
const HIM = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };

async function chat() {
  const a = await app();
  a.good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  const s = await a.start();
  await a.online();
  await press(s, "calm_fox");
  await turn();
  expect(s.text()).toContain("hello abc");
  return { a, s };
}
const gone = (a: App) => {
  a.good(LIST, { items: [] });
  a.answers.set(HISTORY, () => no(404, "not_found"));
  a.answers.set(PROFILE_LINE, () => no(404, "not_found"));
};
/** Discovery with `pages` pages; the lines asked are counted by the app's own list. */
const discovery = (a: App, answer: (line: string) => Response | Promise<Response>) => {
  const get = a.answers.get.bind(a.answers);
  a.answers.get = ((line: string) => (line.startsWith("GET /v1/discovery") ? () => answer(line) : get(line))) as never;
};
const tapText = async (s: Screen, starts: string) => {
  const host = s.hosts().find((one) => typeof one.props.onClick === "function" && s.words(one).startsWith(starts));
  if (host === undefined) throw new Error(`no ${starts} in ${s.text()}`);
  host.props.onClick({ nativeEvent: {}, stopPropagation: () => undefined, preventDefault: () => undefined, persist: () => undefined });
  await turn();
  await turn();
};
const type = async (s: Screen, label: string, text: string) => {
  s.field(label)!.props.onChangeText(text);
  await turn();
};
const done = (s: Screen) => s.render(null);

test("report: chosen kind, words and message go through the closing and to the right person", async () => {
  const { a, s } = await chat();
  await press(s, "Report message");
  await press(s, "Report");
  await press(s, "Threats or violence");
  const label = s.hosts().find((host) => typeof host.props.onChangeText === "function" && host.props.accessibilityLabel !== "Message")!.props.accessibilityLabel;
  await type(s, label, "what was written");
  gone(a);
  await a.front();
  expect(s.text()).toContain(CHAT_GONE_REPORT_TEXT);
  expect(s.text()).not.toContain("calm_fox");
  expect(s.text()).not.toContain("hello abc");
  expect(s.field(label)!.props.value).toBe("what was written");
  a.answers.set("POST /v1/reports", () => new Response(null, { status: 204 }));
  await press(s, "Send report");
  const sent = a.sent.filter(({ line }) => line === "POST /v1/reports").map(({ body }) => JSON.parse(body as string));
  expect(sent).toEqual([{ targetAccountId: FRIEND, context: "chat", category: "threats_or_violence", text: "what was written", messageId: makeMessage("abc", "x").id }]);
  expect(s.text()).toContain("Thanks, we received your report.");
  expect(s.errors.map(String)).toEqual([]);
  done(s);
});

test("a report that fails after the closing: the box says it without a name, and Try again reaches the person", async () => {
  const { a, s } = await chat();
  await press(s, "Report");
  await press(s, "Harassment");
  gone(a);
  await a.front();
  a.answers.set("POST /v1/reports", () => no(503, "internal"));
  await press(s, "Send report");
  await press(s, "Back");
  expect(s.text()).toContain(CHAT_GONE_TEXT);
  console.log("box:", s.text());
  expect(s.text()).not.toContain("calm_fox");
  a.answers.set("POST /v1/reports", () => new Response(null, { status: 204 }));
  const from = a.sent.length;
  await press(s, "Try again");
  expect(a.count("POST /v1/reports", from)).toBe(1);
  done(s);
});

test("own Block, whose event comes before its answer: what is said", async () => {
  const { a, s } = await chat();
  const wait = deferred<Response>();
  a.answers.set("POST /v1/blocks", () => { gone(a); return wait.promise; });
  await press(s, "Block");
  a.owner.scopes.current()!.bus.publish({ v: 1, eventId: "evt_EEEEEEEEEEEEEEEEEEEEEE", type: "block.applied", accountId: FRIEND } as never);
  await a.front();
  console.log("own block:", s.text().slice(0, 200));
  wait.resolve(new Response(null, { status: 204 }));
  await turn(); await turn();
  console.log("own block, answered:", s.text().slice(0, 200));
  expect(s.text()).not.toContain("hello abc");
  expect(s.errors.map(String)).toEqual([]);
  done(s);
});

test("200 friends, only the 404 of the history closes; the list then has not the friend", async () => {
  const a = await app();
  const others = Array.from({ length: 199 }, (_, n) => friend(n));
  a.good(LIST, { items: [HIM, ...others] });
  a.good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  const s = await a.start();
  await a.online();
  await press(s, "calm_fox");
  // A newer friend pushed him out of the 200: he is still there.
  a.good(LIST, { items: Array.from({ length: 200 }, (_, n) => friend(n)) });
  await a.front();
  expect(s.text()).toContain("hello abc");
  a.answers.set(HISTORY, () => no(404, "not_found"));
  await a.front();
  expect(s.text()).toContain(CHAT_GONE_TEXT);
  expect(s.text()).not.toContain("calm_fox");
  done(s);
});

test("a chat that closes beneath a call says nothing aloud there", async () => {
  const { a, s } = await chat();
  await a.ring();
  gone(a);
  said.length = 0;
  await a.front();
  console.log("aloud beneath a call:", JSON.stringify(said));
  expect(said).not.toContain(CHAT_GONE_TEXT);
  done(s);
});

test("a profile: an old 404 (suspended) that arrives after a newer 200 (lifted) closes nothing", async () => {
  const a = await app();
  discovery(a, () => jsonResponse({ items: [CARD], nextCursor: null }));
  a.good(PROFILE_LINE, CARD);
  const s = await a.start();
  await a.online();
  await press(s, "Find friends");
  await press(s, "music");
  await press(s, "Browse");
  await tapText(s, "calm_fox");
  const old = deferred<Response>();
  a.answers.set(PROFILE_LINE, () => old.promise);
  await a.front();
  a.good(PROFILE_LINE, CARD);
  await a.front();
  old.resolve(no(404, "not_found"));
  await turn(); await turn();
  expect(s.button("Report")).toBeDefined();
  expect(s.text()).not.toContain(PROFILE_GONE_TEXT);
  done(s);
});

test("search results: an old list that arrives after a newer one does not bring the person back", async () => {
  const a = await app();
  let answer: () => Response | Promise<Response> = () => jsonResponse({ items: [CARD], nextCursor: null });
  discovery(a, () => answer());
  const s = await a.start();
  await a.online();
  await press(s, "Find friends");
  await press(s, "music");
  await press(s, "Browse");
  const old = deferred<Response>();
  answer = () => old.promise;
  await a.front();
  answer = () => jsonResponse({ items: [], nextCursor: null });
  await a.front();
  expect(s.text()).not.toContain("calm_fox");
  old.resolve(jsonResponse({ items: [CARD], nextCursor: null }));
  await turn(); await turn();
  expect(s.text()).not.toContain("calm_fox");
  done(s);
});

test("a late 404 of a profile that was left says nothing about the next one", async () => {
  const a = await app();
  const NEXT = { accountId: friend(7).friend, handle: "other_7", interests: ["music"], languages: ["en"] };
  discovery(a, () => jsonResponse({ items: [CARD, NEXT], nextCursor: null }));
  a.good(PROFILE_LINE, CARD);
  a.good(`GET /v1/profiles/${NEXT.accountId}`, NEXT);
  const s = await a.start();
  await a.online();
  await press(s, "Find friends");
  await press(s, "music");
  await press(s, "Browse");
  await tapText(s, "calm_fox");
  const late = deferred<Response>();
  a.answers.set(PROFILE_LINE, () => late.promise);
  await a.front();
  await press(s, "Back");
  await tapText(s, "other_7");
  late.resolve(no(404, "not_found"));
  await turn(); await turn();
  await press(s, "Back");
  console.log("after leaving other_7:", s.text().includes(PROFILE_GONE_TEXT));
  expect(s.text()).not.toContain(PROFILE_GONE_TEXT);
  done(s);
});

test("requests: start, a return, a reconnection, both at once, with 200 friends, five pages of search or an open chat", async () => {
  const lines: string[] = [];
  const count = (a: App, from: number) => {
    const by = new Map<string, number>();
    for (const line of a.lines(from)) { const key = line.split("?")[0]!; by.set(key, (by.get(key) ?? 0) + 1); }
    return JSON.stringify([...by]);
  };
  const { a, s } = await chat();
  lines.push(`start to open chat: ${count(a, 0)}`);
  let from = a.sent.length;
  await a.front(); lines.push(`chat, return: ${count(a, from)}`);
  from = a.sent.length;
  await a.online(); lines.push(`chat, socket open: ${count(a, from)}`);
  done(s);
  unfake(); fakes();
  const b = await app();
  let page = 0;
  discovery(b, () => jsonResponse({ items: [{ ...CARD, accountId: friend(page).friend }], nextCursor: (page += 1) % 5 === 0 ? null : `c${page}` }));
  const t = await b.start();
  await b.online();
  await press(t, "Find friends"); await press(t, "music"); await press(t, "Browse");
  const more = () => t.hosts().find((host) => typeof host.props.onClick === "function" && /more/i.test(t.words(host)));
  for (let n = 0; n < 4; n += 1) { const button = more(); if (button !== undefined) await tapText(t, t.words(button)); }
  from = b.sent.length;
  await b.front(); for (let n = 0; n < 6; n += 1) await turn();
  lines.push(`search, return: ${count(b, from)}`);
  from = b.sent.length;
  await Promise.all([b.front(), b.online()]); for (let n = 0; n < 6; n += 1) await turn();
  lines.push(`search, return and socket at once: ${count(b, from)}`);
  console.log(lines.join("\n"));
  done(t);
});

test("what stays in memory of the person after the closing", async () => {
  const { a, s } = await chat();
  await type(s, "Message", "half a sentence");
  gone(a);
  await a.front();
  expect(s.text()).not.toContain("half a sentence");
  const box = safetyOutboxFor(a.owner.scopes.current()!)!;
  expect(box.draft(FRIEND)).toBe("");
  // A late message event of the closed chat shows nothing.
  a.owner.scopes.current()!.bus.publish({ v: 1, eventId: "evt_EEEEEEEEEEEEEEEEEEEEEE", type: "chat.message", message: makeMessage("late", "2026-12-24T00:00:01.000Z", FRIEND) } as never);
  await turn();
  expect(s.text()).not.toContain("hello late");
  expect(s.text()).not.toContain("calm_fox");
  await pressBack();
  done(s);
});
