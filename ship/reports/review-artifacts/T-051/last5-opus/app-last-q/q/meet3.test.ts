// Review only (258e6b2f): the landing after an accepted question between tabs, covers and a second acceptance; the phone's back at set-up; the hello sent.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no, back, pressBack, PROFILE } from "../a10/app";
import { finger } from "./finger";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes("android"));
afterEach(() => unfake());
type Held = ReturnType<typeof deferred<Response>>;
const ID = (p: string, c: string) => `${p}_${c.repeat(22)}`;
const R = [makeRequest({ introPromptId: "ask_tea" }), makeRequest({ id: ID("freq", "Q") as never, from: ID("acct", "Q") as never, introPromptId: "ask_song" })];
const F = R.map((r, i) => ({ id: ID("fshp", "ST"[i]!), friend: r.from, friendHandle: ["calm_fox", "slow_hare"][i]!, since: "2026-12-25T10:00:00.000Z", opener: { askedBy: r.from, introPromptId: r.introPromptId } }));
const ASKED = /asked: /;

async function requests() {
  const a = await app(); a.good("GET /v1/friendships", { items: [] }); a.good("GET /v1/friend-requests", { items: R });
  const posts: Held[] = []; const reads: Held[] = [];
  for (const r of R) a.answers.set(`POST /v1/friend-requests/${r.id}/actions`, () => { const one = deferred<Response>(); posts.push(one); return one.promise; });
  const s = await a.start(); await a.online(); await press(s, "Requests");
  a.answers.set("GET /v1/friendships", () => { const one = deferred<Response>(); reads.push(one); return one.promise; });
  const yes = async (n: number, i: number) => { posts[n]!.resolve(jsonResponse({ ...R[i]!, status: "accepted" })); await turn(); await turn(); };
  const list = async (n: number, ...items: unknown[]) => { reads[n]!.resolve(jsonResponse({ items })); await turn(); await turn(); };
  return { a, s, posts, reads, yes, list, end: () => s.render(null) };
}
test("control: accept, list: the chat opens with the question", async () => {
  const q = await requests(); try { await press(q.s, "Accept"); await q.yes(0, 0); await q.list(0, F[0]); expect(q.s.text()).toMatch(ASKED); } finally { q.end(); }
});
test("tab and back during the POST: no landing", async () => {
  const q = await requests(); try { await press(q.s, "Accept"); await press(q.s, "Settings"); await press(q.s, "Requests"); await q.yes(0, 0); if (q.reads.length > 0) await q.list(0, F[0]); expect(q.s.text()).not.toMatch(ASKED); } finally { q.end(); }
});
test("tab and back during the GET: no landing", async () => {
  const q = await requests(); try { await press(q.s, "Accept"); await q.yes(0, 0); await press(q.s, "Settings"); await press(q.s, "Requests"); await q.list(0, F[0]); expect(q.s.text()).not.toMatch(ASKED); } finally { q.end(); }
});
test("two accepted quickly: exactly one chat, one of the two, and both are friends", async () => {
  const q = await requests();
  try {
    await press(q.s, "Accept"); q.s.tap("Accept"); await turn(); const n = q.posts.length;
    if (n < 2) { const all = q.s.hosts().filter((h) => typeof h.props.onClick === "function" && q.s.words(h) === "Accept"); (all.at(-1)!.props as any).onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} }); await turn(); }
    expect(q.posts).toHaveLength(2);
    await q.yes(0, 0); await q.yes(1, 1); console.log("reads", q.reads.length);
    await q.list(0, F[0]); console.log("after the first list:", q.s.text().slice(0, 90));
    await q.list(q.reads.length - 1, F[0], F[1]); console.log("after the second:", q.s.text().slice(0, 90)); expect(q.s.text()).toMatch(ASKED);
  } finally { q.end(); }
});
test("the friendship ended before the list came: no chat, later lists open nothing", async () => {
  const q = await requests(); try { await press(q.s, "Accept"); await q.yes(0, 0); await q.list(0); expect(q.s.text()).not.toMatch(ASKED); await q.a.front(); await q.list(q.reads.length - 1, F[0]); expect(q.s.text()).not.toMatch(ASKED); } finally { q.end(); }
});
test("the phone's back at the first set-up of the profile", async () => {
  const a = await app(); a.answers.set("GET /v1/me/profile", () => no(404, "not_found")); const s = await a.start();
  console.log("set-up:", s.text().slice(0, 80), "| listeners", back.length, "| taken", await pressBack());
  s.render(null);
});
async function person(own: unknown = PROFILE) {
  const a = await app(); a.good("GET /v1/me/profile", own); const card = { accountId: FRIEND, handle: "quiet_owl", languages: ["en"], interests: ["music"] };
  a.good(`GET /v1/profiles/${FRIEND}`, card); const get = a.answers.get.bind(a.answers);
  a.answers.get = (line) => line.startsWith("GET /v1/discovery") ? () => jsonResponse({ items: [card], nextCursor: null }) : get(line);
  const posts: Held[] = []; a.answers.set("POST /v1/friend-requests", () => { const one = deferred<Response>(); posts.push(one); return one.promise; });
  const s = await a.start(); await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse");
  const open = async () => { const tile = s.hosts().find((h) => typeof h.props.onClick === "function" && s.words(h).includes("quiet_owlYou"))!; (tile.props as any).onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} }); await turn(); await turn(); };
  await open(); return { a, s, posts, open, end: () => s.render(null) };
}
test("H1: sent, Back, opened again: is the hello offered once more?", async () => {
  const q = await person();
  try {
    await press(q.s, "Send friend request"); q.posts[0]!.resolve(jsonResponse(makeRequest({ from: PROFILE.accountId as never, to: FRIEND as never }), 201)); await turn(); await turn();
    expect(q.s.text()).toContain("Friend request sent."); await press(q.s, "Back"); await q.open();
    console.log("H1 second visit:", q.s.text().slice(0, 260)); expect(q.s.button("Send friend request")).toBeUndefined();
  } finally { q.end(); }
});
test("H2: the sending fails: said, offered, and the next tap goes", async () => {
  const q = await person();
  try {
    await press(q.s, "Send friend request"); q.posts[0]!.reject(new Error("offline")); await turn(); await turn();
    console.log("H2:", q.s.text().slice(0, 300)); expect(q.s.text()).toMatch(/reach|wrong/); await press(q.s, "Send friend request"); expect(q.posts).toHaveLength(2);
  } finally { q.end(); }
});
test("H3: a finger slides off Send, then the list is closed and another hello is chosen: a real tap goes", async () => {
  const q = await person({ ...PROFILE, languages: ["en"] });
  try {
    const f = finger(() => q.s.button("Send friend request")!.props as any); f.down(); f.off(); f.upOutside(); await turn();
    await press(q.s, "Choose other words"); await press(q.s, "We both speak English!");
    const g = finger(() => q.s.button("Send friend request")!.props as any); g.down(); g.up(); await turn(); expect(q.posts).toHaveLength(1);
  } finally { q.end(); }
});
test("H4: the same with a screen reader's activation", async () => {
  const q = await person({ ...PROFILE, languages: ["en"] });
  try {
    const f = finger(() => q.s.button("Send friend request")!.props as any); f.down(); f.off(); f.upOutside(); await turn();
    await press(q.s, "Choose other words"); await press(q.s, "We both speak English!");
    await press(q.s, "Send friend request"); console.log("H4 after one activation:", q.posts.length); await press(q.s, "Send friend request"); console.log("H4 after two:", q.posts.length); expect(q.posts.length).toBeGreaterThan(0);
  } finally { q.end(); }
});
