// Review only, questions 2 and 7: the joined app. A chat closes itself beneath each cover; the report's words.
import { AccountId } from "@yaarian/shared";

import { app, fakes, unfake, press, turn, pass, reach, no, jsonResponse, said, deferred, toDelete, DEL, FRIEND, Socket, type App, type Screen } from "./app";
import { FRIENDSHIP, makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { CHAT_GONE_REPORT_TEXT, CHAT_GONE_TEXT, PROFILE_GONE_REPORT_TEXT, PROFILE_GONE_TEXT } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/goneTexts";
import { safetyOutboxFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";

let roots: Screen[] = [];
beforeEach(() => { fakes(); roots = []; });
afterEach(() => { roots.forEach((s) => s.render(null)); expect(roots.flatMap((s) => s.errors).map(String)).toEqual([]); unfake(); });

const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const NEXT = { accountId: AccountId.parse(`acct_${"N".repeat(22)}`), handle: "other_7", interests: ["music"], languages: ["en"] };
const CARD = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
const gone = (a: App) => { a.good("GET /v1/friendships", { items: [] }); a.answers.set(HISTORY, () => no(404, "not_found")); a.answers.set(`GET /v1/profiles/${FRIEND}`, () => no(404, "not_found")); };
const words = (s: Screen) => s.hosts().find((host) => typeof host.props.onChangeText === "function" && host.props.accessibilityLabel !== "Message");
const type = async (s: Screen, text: string) => { words(s)!.props.onChangeText(text); await turn(); };
async function chat() {
  const a = await app();
  a.good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  a.answers.set("POST /v1/reports", () => new Response(null, { status: 204 }));
  const s = await a.start(); roots.push(s);
  await a.online();
  await press(s, "calm_fox"); await turn();
  return { a, s };
}
const box = (a: App) => safetyOutboxFor(a.owner.scopes.current()!)!;
const live = (s: Screen, text: string) => reach(s).lives.filter((line) => line.includes(text)).length;

const covers = {
  "the update notice": async (a: App, s: Screen) => {
    a.answers.set("GET /v1/catalog", () => no(403, "client_too_old")); // else the return takes the cover away
    a.answers.set("GET /v1/me/profile", () => no(403, "client_too_old"));
    await a.owner.scopes.current()!.api.getMyProfile().catch(() => null); await turn();
    a.good("GET /v1/me/profile", { accountId: "acct_AAAAAAAAAAAAAAAAAAAAAA", handle: "me_here", interests: ["music"], languages: ["en"] });
    return async () => { await press(s, "Not now"); };
  },
  "a call": async (a: App, s: Screen) => { const ring = await a.ring(); return async () => { await pass(520); await a.giveUp(ring); await pass(520); if (s.button("Close") !== undefined) await press(s, "Close"); }; },
} as Record<string, (a: App, s: Screen) => Promise<() => Promise<void>>>;

test.each(Object.keys(covers))("a chat closes itself beneath %s: silent there; seen afterwards", async (name) => {
  const { a, s } = await chat();
  const off = await covers[name]!(a, s);
  expect(reach(s).buttons).not.toContain("Send");
  gone(a); said.length = 0;
  Socket.all.at(-1)!.onclose?.(); await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));
  const beneath = said.filter((one) => one === CHAT_GONE_TEXT).length;
  await off(); await turn();
  const after = said.filter((one) => one === CHAT_GONE_TEXT).length - beneath;
  console.log(`${name}: beneath ${beneath}, after ${after}; drawn ${s.text().includes(CHAT_GONE_TEXT)}`);
  expect(s.text()).toContain(CHAT_GONE_TEXT);
  expect(s.text()).not.toContain("hello abc");
  expect(beneath).toBe(0);
});

test("the sign-out question and the delete screen, taken in Settings, over a friends list that empties", async () => {
  const { a, s } = await chat();
  await press(s, "Back"); await press(s, "Settings");
  await press(s, "Sign out on this phone");
  gone(a); await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));
  await pass(520); await press(s, "Stay signed in");
  await press(s, "Friends"); expect(s.text()).not.toContain("calm_fox");
  await toDelete(s); await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000)); await press(s, "Keep my account");
  expect(reach(s).buttons).toContain("Friends");
});

test("an open chat, then suspended and lifted: nothing of the chat stays, the list is read again", async () => {
  const { a, s } = await chat();
  await press(s, "Report"); await type(s, "half written");
  a.server.barred = { status: "suspended", reason: "rules", until: null };
  Socket.all.at(-1)!.onclose?.(); await turn(); await turn(); await new Promise((r) => setTimeout(r, 11_000));
  expect(s.text()).toContain("suspended"); expect(s.text()).not.toContain("hello abc");
  gone(a); a.server.barred = null;
  await press(s, "Check again"); await turn();
  expect(s.text()).toContain("No friends yet"); expect(s.text()).not.toContain("half written");
  console.log("after the lift the words are:", JSON.stringify(box(a).draft(FRIEND)));
});

test.each(["open", "closed"])("the report's words, form %s, the person goes under a call: kept, sent to that person, gone after", async (form) => {
  const { a, s } = await chat();
  await press(s, "Report"); await press(s, "Harassment"); await type(s, "what they did");
  if (form === "closed") await press(s, "Report");
  const ring = await a.ring();
  gone(a); await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));
  await pass(520); await a.giveUp(ring); await pass(520); if (s.button("Close") !== undefined) await press(s, "Close");
  expect(s.text()).toContain(CHAT_GONE_REPORT_TEXT);
  if (form === "closed") await press(s, "Report");
  expect(words(s)!.props.value).toBe("what they did");
  await press(s, "Harassment");
  if (/disabled/.test("") || a.count("POST /v1/reports") === 0) { { await new Promise((r) => setTimeout(r, 560)); await press(s, "Send report"); } if (a.count("POST /v1/reports") === 0) { await press(s, "Harassment"); { await new Promise((r) => setTimeout(r, 560)); await press(s, "Send report"); } } }
  const bodies = a.sent.filter(({ line }) => line === "POST /v1/reports").map(({ body }) => JSON.parse(body as string));
  expect(bodies).toEqual([expect.objectContaining({ targetAccountId: FRIEND, context: "chat", category: "harassment", text: "what they did" })]);
  expect(box(a).draft(FRIEND)).toBe("");
  await press(s, "Back");
  expect(s.text()).toContain(CHAT_GONE_TEXT); expect(s.text()).not.toContain("calm_fox");
});

test("Back from the kept form without sending: where are the words, and the next person's form", async () => {
  const { a, s } = await chat();
  await press(s, "Report"); await type(s, "never sent");
  gone(a); await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));
  await press(s, "Back");
  console.log("after Back:", JSON.stringify(box(a).draft(FRIEND)), "|", s.text().slice(0, 90));
  a.good("GET /v1/friendships", { items: [{ id: `fshp_${"N".repeat(22)}`, friend: NEXT.accountId, friendHandle: "other_7", since: "2026-12-01T10:00:00.000Z" }] });
  await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));
  await press(s, "other_7"); await press(s, "Report");
  expect(words(s)!.props.value).toBe("");
});

test("the words emptied by hand and the form closed: the chat closes by itself", async () => {
  const { a, s } = await chat();
  await press(s, "Report"); await type(s, "x"); await type(s, ""); await press(s, "Report");
  gone(a); await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));
  expect(s.text()).toContain(CHAT_GONE_TEXT);
});

test("a report on its way when the person goes, its answer late: no words left, no report view that stays", async () => {
  const { a, s } = await chat();
  const late = deferred<Response>();
  a.answers.set("POST /v1/reports", () => late.promise);
  await press(s, "Report"); await press(s, "Harassment"); await type(s, "sent just now"); { await new Promise((r) => setTimeout(r, 560)); await press(s, "Send report"); }
  gone(a); await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));
  late.resolve(new Response(null, { status: 204 })); await turn(); await turn();
  expect(box(a).draft(FRIEND)).toBe("");
  expect(s.text()).toContain("Thanks, we received your report.");
  await press(s, "Back"); expect(s.text()).toContain(CHAT_GONE_TEXT);
});

test("a profile with words, form closed, the person goes; the other person's profile next", async () => {
  const a = await app();
  const get = a.answers.get.bind(a.answers);
  a.answers.get = ((line: string) => (line.startsWith("GET /v1/discovery") ? () => jsonResponse({ items: [CARD, NEXT], nextCursor: null }) : get(line))) as never;
  a.good(`GET /v1/profiles/${FRIEND}`, CARD); a.good(`GET /v1/profiles/${NEXT.accountId}`, NEXT);
  a.answers.set("POST /v1/reports", () => new Response(null, { status: 204 }));
  const s = await a.start(); roots.push(s); await a.online();
  const card = async (name: string) => { s.hosts().find((h) => typeof h.props.onClick === "function" && s.words(h).slice(1).startsWith(name))!.props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} }); await turn(); await turn(); };
  await press(s, "Find friends"); await press(s, "music"); await press(s, "Browse"); await card("calm_fox");
  await press(s, "Report"); await type(s, "about the fox"); await press(s, "Report");
  gone(a); await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));
  expect(s.text()).toContain(PROFILE_GONE_REPORT_TEXT);
  await press(s, "Report"); expect(words(s)!.props.value).toBe("about the fox");
  await press(s, "Back"); expect(s.text()).toContain(PROFILE_GONE_TEXT);
  await card("other_7"); await press(s, "Report"); expect(words(s)!.props.value).toBe("");
});

test("the words and a deletion of my own account, or signing out: gone, also for the next account", async () => {
  for (const way of ["delete", "sign out"]) {
    const { a, s } = await chat();
    await press(s, "Report"); await type(s, "secret words");
    const old = box(a);
    if (way === "delete") { await a.auth.deleteAccount(); } else await a.auth.signOut();
    await turn(); await turn();
    expect(old.draft(FRIEND)).toBe("");
    expect(JSON.stringify([...a.disk.data.values()])).not.toContain("secret words");
    await a.auth.register({ handle: "fresh_one", declaredAdult: true, acceptedTerms: true } as never); await turn();
    expect(box(a).draft(FRIEND)).toBe("");
    expect(s.text()).not.toContain("secret words");
  }
});

test("live lines: what is drawn as live is there once", async () => {
  const { a, s } = await chat();
  gone(a); said.length = 0; await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));
  console.log("said:", JSON.stringify(said), "live lines:", live(s, CHAT_GONE_TEXT));
  expect(said.filter((one) => one === CHAT_GONE_TEXT)).toHaveLength(1);
  await a.front(); await a.front(); expect(said.filter((one) => one === CHAT_GONE_TEXT)).toHaveLength(1);
  expect(a.count(DEL)).toBe(0);
});
