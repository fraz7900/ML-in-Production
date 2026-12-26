// Review O (73, 136 to 138, 206): visits to somebody already asked, and Save with a tab or Back in the same turn.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, PROFILE, no, pressBack } from "../a10/app";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes("android"));
afterEach(() => unfake());
type Held = ReturnType<typeof deferred<Response>>;
const CARD = { accountId: FRIEND, handle: "quiet_owl", languages: ["en"], interests: ["music"] };
const ME = PROFILE.accountId as never;
const mine = (status: string) => makeRequest({ from: ME, to: FRIEND as never, status: status as never });
const theirs = (status: string) => makeRequest({ from: FRIEND as never, to: ME, status: status as never });
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
const SEND = "Send friend request"; const L = "GET /v1/friend-requests"; const P = "POST /v1/friend-requests";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function search() {
  const a = await app(); const w = { list: [] as unknown[], fail: false, hold: false }; const reads: { sampled: unknown[]; held: Held }[] = [];
  a.good("GET /v1/friendships", { items: [] }); a.good(`GET /v1/profiles/${FRIEND}`, CARD);
  a.answers.set(L, () => { if (w.fail) return no(500, "internal"); if (!w.hold) return jsonResponse({ items: w.list }); const held = deferred<Response>(); reads.push({ sampled: w.list, held }); return held.promise; });
  a.answers.set(P, () => { w.list = [mine("pending")]; return jsonResponse(mine("pending"), 201); });
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line: string) => (line.startsWith("GET /v1/discovery") ? () => jsonResponse({ items: [CARD], nextCursor: null }) : get(line));
  const s = await a.start(); await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse");
  const settle = async () => { for (let k = 0; k < 4; k += 1) await turn(); };
  const visit = async () => { (s.hosts().find((h: any) => typeof h.props.onClick === "function" && s.words(h).includes("quiet_owlYou"))!.props as any).onClick(event); await settle(); };
  const answer = async (n: number) => { reads[n]!.held.resolve(jsonResponse({ items: reads[n]!.sampled })); await settle(); };
  return { a, s, w, reads, visit, settle, answer, offered: () => s.button(SEND) !== undefined, back: async () => { await press(s, "Back"); await settle(); }, end: () => s.render(null) };
}
const said = (text: string) => ["Friend request sent.", "You've sent a request.", "They've already asked you.", "You're already connected", "Something went wrong", "Can't reach"].filter((one) => text.includes(one));

test("V1 second visit to somebody asked: list loading, failing, old, then the truth", async () => {
  const q = await search(); try {
    await q.visit(); await press(q.s, SEND); await q.settle(); await q.back();
    q.w.hold = true; await q.visit(); const loading = q.offered(); await q.back();
    q.w.hold = false; q.w.fail = true; await q.visit(); const failing = q.offered(); await q.a.online(); await q.settle(); const failing2 = q.offered(); await q.back();
    q.w.fail = false; q.w.list = [mine("declined")]; await q.visit(); const declined = q.offered(); await q.back();
    console.log("loading", loading, "failing", failing, failing2, "declined", declined, "unread answers", q.reads.length);
    expect([loading, failing, failing2, declined]).toEqual([false, false, false, true]);
  } finally { q.end(); }
});
test.each(["cancelled", "expired", "declined"])("V2 a request that is %s: the hello comes back at the next visit and on the open profile", async (status) => {
  const q = await search(); try { await q.visit(); await press(q.s, SEND); await q.settle(); q.w.list = [mine(status)]; await q.a.online(); await q.settle(); const open = q.offered(); await q.back(); await q.visit(); console.log(status, "open", open, "next visit", q.offered(), said(q.s.text())); expect([open, q.offered()]).toEqual([true, true]); } finally { q.end(); }
});
test("V3 nothing sent to this person: a loading or failing list blocks nothing", async () => {
  const q = await search(); try { q.w.hold = true; await q.visit(); expect(q.offered()).toBe(true); await q.back(); q.w.hold = false; q.w.fail = true; await q.visit(); expect(q.offered()).toBe(true); } finally { q.end(); }
});
test("V4 left while the sending is out and opened again: the list was asked BEFORE the sending arrived", async () => {
  const q = await search(); try {
    const post = deferred<Response>(); q.a.answers.set(P, () => post.promise);
    await q.visit(); await press(q.s, SEND); await q.back(); q.w.hold = true; await q.visit(); const during = q.offered();
    q.w.list = [mine("pending")]; post.resolve(jsonResponse(mine("pending"), 201)); await q.settle(); const after = q.offered();
    await q.answer(q.reads.length - 1); const oldList = q.offered(); await q.back(); await q.visit(); const third = q.offered();
    console.log("while sending", during, "sent", after, "old list answered", oldList, "third visit, list loading", third);
    expect(third).toBe(false);
  } finally { q.end(); }
});
test.each([["their request stands", () => [theirs("pending")]], ["we are friends", () => [theirs("accepted")]], ["my old request accepted", () => [mine("accepted")]]])("V5 refused with conflict, %s: the sentence, and what a return makes of it", async (_what, list) => {
  const q = await search(); try {
    q.a.answers.set(P, () => no(409, "conflict")); q.w.list = list() as unknown[];
    await q.visit(); const first = q.offered(); if (first) { await press(q.s, SEND); await q.settle(); }
    const one = [q.offered(), ...said(q.s.text())]; await q.a.online(); await q.settle(); const two = [q.offered(), ...said(q.s.text())]; await q.back(); await q.visit();
    console.log(_what, "| offered at first", first, "| after the tap", one, "| after a new connection", two, "| next visit", q.offered(), said(q.s.text()));
  } finally { q.end(); }
});
test("V6 accepted while the profile is closed; next visit while the list loads or fails", async () => {
  const q = await search(); try { await q.visit(); await press(q.s, SEND); await q.settle(); q.w.list = [mine("accepted")]; await q.a.online(); await q.settle(); const open = q.offered(); await q.back(); q.w.hold = true; await q.visit(); console.log("open profile", open, "next visit while loading", q.offered(), said(q.s.text())); expect(open).toBe(false); } finally { q.end(); }
});
test("V7 lost answer, then the list says it stands: the sentence replaces the error", async () => {
  const q = await search(); try { q.a.answers.set(P, () => { q.w.list = [mine("pending")]; throw new Error("offline"); }); await q.visit(); await press(q.s, SEND); await q.settle(); const a = said(q.s.text()); await q.a.online(); await q.settle(); console.log(a, said(q.s.text()), q.offered()); expect(said(q.s.text())).toEqual(["You've sent a request."]); } finally { q.end(); }
});

const SAVE = "Save profile"; const TABS = ["Friends", "Find friends", "Requests"];
async function edit() {
  const a = await app(); const puts: Held[] = []; const s = await a.start(); await press(s, "Settings"); await press(s, "Edit your profile"); await turn();
  a.answers.set("PUT /v1/me/profile", () => { const one = deferred<Response>(); puts.push(one); return one.promise; });
  const field = () => s.hosts().find((h: any) => typeof h.props.onChangeText === "function" && h.props.accessibilityLabel === "About you")!.props as any;
  field().onChangeText("Final word"); await turn();
  return { a, s, puts, hit: (label: string) => (s.button(label)!.props as any).onClick(event), end: () => s.render(null) };
}
test.each(TABS)("E1 Save and the tab %s in one turn: waits for the save, no question", async (tab) => {
  const q = await edit(); try {
    q.hit(SAVE); q.hit(tab); await turn(); await wait(650); await turn();
    const text = q.s.text(); const during = { form: q.s.button(SAVE) !== undefined || /Saving|Save/.test(text), asks: text.includes("Your changes are not saved"), puts: q.puts.length };
    q.puts[0]!.resolve(jsonResponse({ ...PROFILE, bio: "Final word" })); await turn(); await turn(); const after = q.s.text(); await press(q.s, tab); await turn();
    console.log(tab, during, "after", after.slice(0, 60), "| then", q.s.text().slice(0, 60)); expect(during).toEqual({ form: true, asks: false, puts: 1 }); expect(after).not.toContain("About you");
  } finally { q.end(); }
});
test("E2 Save and Back in one turn; a failed save gives tabs and Back their question again", async () => {
  const q = await edit(); try {
    q.hit(SAVE); pressBack(); await turn(); await wait(650); await turn(); expect(q.s.text()).not.toContain("not saved."); expect(q.puts.length).toBe(1);
    q.puts[0]!.resolve(no(500, "internal")); await turn(); await turn(); q.hit("Friends"); await turn(); const asks = q.s.text().includes("Your changes are not saved"); console.log("after the failed save the tab asks", asks); expect(asks).toBe(true);
  } finally { q.end(); }
});
test("E3 the tab first, then Save in one turn", async () => {
  const q = await edit(); try { q.hit("Friends"); q.hit(SAVE); await turn(); await wait(650); await turn(); console.log("tab then save:", q.puts.length, "puts;", q.s.text().slice(0, 200)); } finally { q.end(); }
});
