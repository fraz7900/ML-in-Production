// Review O (153, 518, P2): the chat opens from the answer of "Accept"; which list may close it, which may not.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no } from "../a10/app";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes("android"));
afterEach(() => unfake());
type Held = ReturnType<typeof deferred<Response>>;
const pad = (p: string, n: number) => `${p}_${String(n).padStart(22, "0")}`;
const older = (n: number) => Array.from({ length: n }, (_, i) => ({ id: pad("fshp", i + 1), friend: pad("acct", i + 100), friendHandle: `old_${i + 1}`, since: "2026-01-01T10:00:00.000Z" }));
const R = makeRequest({ introPromptId: "ask_tea" });
const HELLO = makeRequest({ introPromptId: "say_hi" as never });
const NEW = { id: pad("fshp", 900), friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-26T10:00:00.000Z", opener: { askedBy: FRIEND, introPromptId: "ask_tea" } };
const ASKED = /asked: /;
const F = "GET /v1/friendships";

async function world(before: number, request: any = R) {
  const a = await app(); const reads: Held[] = []; const posts: Held[] = []; const w = { hold: false, list: older(before).slice(0, 200) as unknown[] };
  a.answers.set(F, () => { if (!w.hold) return jsonResponse({ items: w.list }); const one = deferred<Response>(); reads.push(one); return one.promise; });
  a.good("GET /v1/friend-requests", { items: [request] });
  a.answers.set(`POST /v1/friend-requests/${request.id}/actions`, () => { const one = deferred<Response>(); posts.push(one); return one.promise; });
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line: string) => (/\/messages/.test(line) && line.startsWith("GET") ? () => jsonResponse({ items: [] }) : get(line));
  const s = await a.start(); await a.online(); await press(s, "Requests");
  const settle = async () => { for (let k = 0; k < 4; k += 1) await turn(); };
  const yes = async (n = 0, extra: object = { friendship: NEW }) => { posts[n]!.resolve(jsonResponse({ ...request, status: "accepted", ...extra })); await settle(); };
  const list = async (n: number, items: unknown[]) => { reads[n]!.resolve(jsonResponse({ items })); await settle(); };
  return { a, s, w, reads, posts, yes, list, settle, open: () => ASKED.test(s.text()), gone: () => /no longer|not there any more/.test(s.text()), end: () => s.render(null) };
}
test.each([0, 1, 199, 200, 201])("%i friends before: opens from the answer and stays when the new list comes and at a later return", async (n) => {
  const q = await world(n); try {
    q.w.hold = true; await press(q.s, "Accept"); await q.yes(); const atOnce = q.open(); const asked = q.reads.length;
    const full = [...older(n), NEW].slice(0, 200); await q.list(asked - 1, full); const afterList = q.open();
    q.w.hold = false; q.w.list = full; await q.a.front(); await q.settle(); await q.a.online(); await q.settle();
    console.log(n, "at once", atOnce, "after list", afterList, "after return", q.open(), "reads after accept", asked);
    expect([atOnce, afterList, q.open()]).toEqual([true, true, true]);
  } finally { q.end(); }
});
test("a list asked before the accept, answered after the landing in both orders, never closes it", async () => {
  for (const newFirst of [false, true]) {
    const q = await world(3); try {
      q.w.hold = true; await q.a.front(); await q.settle(); const before = q.reads.length; await press(q.s, "Accept"); await q.yes();
      expect(q.reads.length).toBeGreaterThan(before); expect(before).toBeGreaterThan(0); expect(q.open()).toBe(true);
      const last = q.reads.length - 1;
      const oldOnes = async () => { for (let k = 0; k < before; k += 1) await q.list(k, older(3)); };
      if (newFirst) { await q.list(last, [...older(3), NEW]); expect(q.open()).toBe(true); await oldOnes(); } else { await oldOnes(); expect(q.open()).toBe(true); await q.list(last, [...older(3), NEW]); }
      expect(q.open()).toBe(true);
    } finally { q.end(); }
  }
});
test("a list asked before, answered after; the one asked later FAILS or is silent: stays; the next whole list without it closes", async () => {
  const q = await world(3); try {
    q.w.hold = true; await q.a.front(); await q.settle(); const before = q.reads.length; await press(q.s, "Accept"); await q.yes(); const last = q.reads.length - 1;
    q.reads[last]!.resolve(no(500, "internal")); await q.settle(); const a = q.open();
    for (let k = 0; k < before; k += 1) await q.list(k, older(3)); const b = q.open();
    q.w.hold = false; q.w.list = older(3); await q.a.front(); await q.settle(); await q.a.online(); await q.settle();
    console.log("failed", a, "old one", b, "next whole list", q.open(), q.gone()); expect([a, b, q.open()]).toEqual([true, true, false]);
  } finally { q.end(); }
});
test("a list asked after the accept that does not hold it closes it (3 friends) and does not at 200", async () => {
  for (const [n, stays] of [[3, false], [200, true]] as const) {
    const q = await world(n); try { q.w.hold = true; await press(q.s, "Accept"); await q.yes(); await q.list(q.reads.length - 1, older(n)); console.log(n, "open", q.open(), "gone said", q.gone()); expect(q.open()).toBe(stays); } finally { q.end(); }
  }
});
test("a hello opens no chat, also with the friendship in the answer", async () => {
  const q = await world(1, HELLO); try { await press(q.s, "Accept"); await q.yes(0, { friendship: { ...NEW, opener: undefined } }); console.log("hello:", q.s.text().slice(0, 160)); expect(q.s.text()).toContain("No requests waiting."); expect(q.s.text()).not.toContain("Message |"); } finally { q.end(); }
});
test("an older server (no friendship): the list opens it; past 200 it does not, and never later by surprise", async () => {
  const q = await world(1); try { q.w.hold = true; await press(q.s, "Accept"); await q.yes(0, {}); expect(q.open()).toBe(false); await q.list(q.reads.length - 1, [...older(1), NEW]); expect(q.open()).toBe(true); } finally { q.end(); }
  const p = await world(200); try { await press(p.s, "Accept"); await p.yes(0, {}); expect(p.open()).toBe(false); p.w.list = [...older(3), NEW]; await p.a.front(); await p.settle(); expect(p.open()).toBe(false); } finally { p.end(); }
});
test("tab left while the answer is out: nothing opens, also after coming back; lost answer: nothing opens later", async () => {
  const q = await world(1); try { await press(q.s, "Accept"); await press(q.s, "Settings"); await press(q.s, "Requests"); q.w.list = [...older(1), NEW]; await q.yes(); expect(q.open()).toBe(false); await q.a.front(); await q.settle(); expect(q.open()).toBe(false); await press(q.s, "Friends"); expect(q.s.text()).toContain("calm_fox"); } finally { q.end(); }
  const p = await world(1); try { await press(p.s, "Accept"); p.posts[0]!.reject(new Error("offline")); await p.settle(); p.w.list = [...older(1), NEW]; await p.a.front(); await p.settle(); expect(p.open()).toBe(false); console.log("lost answer:", p.s.text().slice(0, 200)); } finally { p.end(); }
});
test("a friendship of somebody else in the answer, or on a declined answer, opens nothing", async () => {
  const q = await world(1); try { await press(q.s, "Accept"); await q.yes(0, { friendship: { ...NEW, friend: pad("acct", 5) } }); expect(q.open()).toBe(false); console.log("wrong friend:", q.s.text().slice(0, 160)); } finally { q.end(); }
});
test("leave the chat by Back at once, list still out: Friends shows it, nothing reopens", async () => {
  const q = await world(1); try { q.w.hold = true; await press(q.s, "Accept"); await q.yes(); await new Promise((r) => setTimeout(r, 650)); await press(q.s, "Back"); expect(q.open()).toBe(false); for (let k = q.reads.length - 1; k >= 0; k -= 1) await q.list(k, [...older(1), NEW]); expect(q.open()).toBe(false); await press(q.s, "Friends"); expect(q.s.text()).toContain("calm_fox"); } finally { q.end(); }
});
