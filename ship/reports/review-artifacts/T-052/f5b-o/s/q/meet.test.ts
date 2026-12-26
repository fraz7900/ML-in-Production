// Review only (258e6b2f): where two repairs of the ordered reads meet. The real app, the real React; answers come when the test says so.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no } from "../a10/app";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes());
afterEach(() => unfake());
type Held = ReturnType<typeof deferred<Response>>;
const ID = (c: string) => `acct_${c.repeat(22)}`;
const card = (accountId: string, handle: string) => ({ accountId, handle, languages: ["en"], interests: ["music"] });
const fox = card(FRIEND, "calm_fox");
const page = (nextCursor: string | null, ...items: unknown[]) => jsonResponse({ items, nextCursor });
const FAILED = /went wrong|try again|connection|reach/i;

async function search(first: () => Response = () => page(null, fox)) {
  const a = await app(); const s = await a.start(); const reads: Held[] = []; let hold = false;
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line) => line.startsWith("GET /v1/discovery") ? () => { if (!hold) return first(); const one = deferred<Response>(); reads.push(one); return one.promise; } : get(line);
  await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse");
  expect(s.text()).toContain("calm_fox"); hold = true;
  return { a, s, reads, end: () => s.render(null) };
}
test("S1a: refresh out, Browse tapped, Browse fails, then the refresh fails: is anything said?", async () => {
  const q = await search();
  try {
    await q.a.online(); await press(q.s, "Browse"); expect(q.reads).toHaveLength(2);
    q.reads[1]!.reject(new Error("offline")); await turn();
    q.reads[0]!.reject(new Error("offline")); await turn();
    console.log("S1a:", q.s.text());
    expect(q.s.text()).toMatch(FAILED);
  } finally { q.end(); }
});
test("S1b: after that, does the next return read the search again?", async () => {
  const q = await search();
  try {
    await q.a.online(); await press(q.s, "Browse");
    q.reads[1]!.reject(new Error("offline")); await turn();
    q.reads[0]!.reject(new Error("offline")); await turn();
    await q.a.online(); console.log("S1b: reads", q.reads.length);
    expect(q.reads.length).toBe(3);
  } finally { q.end(); }
});
test("S1c: Browse failed but the older refresh answered: does the next return read again?", async () => {
  const q = await search();
  try {
    await q.a.online(); await press(q.s, "Browse");
    q.reads[1]!.reject(new Error("offline")); await turn();
    q.reads[0]!.resolve(page(null, fox)); await turn();
    await q.a.online(); console.log("S1c: reads", q.reads.length, q.s.text());
    expect(q.reads.length).toBe(3);
  } finally { q.end(); }
});
test("S1d: Browse tapped twice, the second fails, then the first: said", async () => {
  const q = await search();
  try {
    await press(q.s, "Browse"); await press(q.s, "Browse"); expect(q.reads).toHaveLength(2);
    q.reads[1]!.reject(new Error("offline")); await turn(); q.reads[0]!.reject(new Error("offline")); await turn();
    expect(q.s.text()).toMatch(FAILED);
  } finally { q.end(); }
});
test("S2: refresh out, Show more tapped, the refresh answers first with one new person on top: nobody is missing", async () => {
  const names = ["aa_one", "bb_two", "cc_three", "dd_four"]; const [A, B, C, D] = names.map((n, i) => card(ID("GHJK"[i]!), n));
  const q = await search(() => page("c1", fox, A, B)); // page 1 = fox A B, page 2 = C D
  try {
    await q.a.online(); await press(q.s, "Show more"); expect(q.reads).toHaveLength(2);
    q.reads[0]!.resolve(page("c2", card(ID("N"), "new_one"), fox, A)); await turn(); // now B is on page 2
    q.reads[1]!.resolve(page(null, C, D)); await turn();
    console.log("S2:", q.s.text());
    expect(q.s.text()).toContain("bb_two");
  } finally { q.end(); }
});

async function requests(friends: unknown[] = []) {
  const a = await app();
  a.good("GET /v1/friendships", { items: friends });
  a.good("GET /v1/friend-requests", { items: [makeRequest({ introPromptId: "ask_tea" })] });
  const s = await a.start(); const reads: Held[] = [];
  const hold = () => a.answers.set("GET /v1/friendships", () => { const one = deferred<Response>(); reads.push(one); return one.promise; });
  return { a, s, reads, hold, end: () => s.render(null) };
}
test("S4a: Friends: the newer read answers before the older: an empty list says it is empty", async () => {
  const q = await requests();
  try {
    q.hold(); await q.a.online(); await q.a.front(); console.log("S4a reads", q.reads.length);
    q.reads.at(-1)!.resolve(jsonResponse({ items: [] })); await turn();
    for (const one of q.reads.slice(0, -1)) one.resolve(jsonResponse({ items: [] })); await turn();
    console.log("S4a:", q.s.text());
    expect(q.s.text()).toContain("No friends yet");
  } finally { q.end(); }
});
test("S4b: the same, the older one fails", async () => {
  const q = await requests();
  try {
    q.hold(); await q.a.online(); await q.a.front();
    q.reads.at(-1)!.resolve(jsonResponse({ items: [] })); await turn();
    for (const one of q.reads.slice(0, -1)) one.reject(new Error("offline")); await turn();
    expect(q.s.text()).toContain("No friends yet");
  } finally { q.end(); }
});
const friendship = { id: "fshp_" + "S".repeat(22), friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-25T10:00:00.000Z", opener: { askedBy: FRIEND, introPromptId: "ask_tea" } };
async function accept(q: Awaited<ReturnType<typeof requests>>, id: string, from: string) {
  q.a.answers.set(`POST /v1/friend-requests/${id}/actions`, () => jsonResponse(makeRequest({ introPromptId: "ask_tea", status: "accepted", from: from as never })));
}
test("L1: an old list without the friendship answers before the new one: still lands", async () => {
  const q = await requests(); const r = makeRequest({ introPromptId: "ask_tea" });
  try {
    await accept(q, r.id, r.from); await press(q.s, "Requests"); q.hold(); await q.a.online(); const before = q.reads.length;
    await press(q.s, "Accept"); expect(q.reads.length).toBe(before + 1);
    q.reads[0]!.resolve(jsonResponse({ items: [] })); await turn();
    q.reads.at(-1)!.resolve(jsonResponse({ items: [{ ...friendship, friend: r.from }] })); await turn(); await turn();
    console.log("L1:", q.s.text());
    expect(q.s.text()).toMatch(/Tea or coffee/); expect(q.s.button("Send")).toBeDefined();
  } finally { q.end(); }
});
test("L2: the read after Accept fails: the person is told or can go on, and a later read does not throw them into the chat", async () => {
  const q = await requests(); const r = makeRequest({ introPromptId: "ask_tea" });
  try {
    await accept(q, r.id, r.from); await press(q.s, "Requests"); q.hold();
    await press(q.s, "Accept"); q.reads[0]!.reject(new Error("offline")); await turn();
    console.log("L2 after the failure:", q.s.text());
    await q.a.front(); q.reads.at(-1)!.resolve(jsonResponse({ items: [{ ...friendship, friend: r.from }] })); await turn(); await turn();
    console.log("L2 after a later read:", q.s.text());
    expect(q.s.button("Accept")).toBeUndefined();
  } finally { q.end(); }
});
test("L3: a newer read out of a return overtakes; the older comes with loading left on; a later list does not open the chat minutes later", async () => {
  const q = await requests(); const r = makeRequest({ introPromptId: "ask_tea" });
  try {
    await accept(q, r.id, r.from); await press(q.s, "Requests"); q.hold();
    await press(q.s, "Accept"); await q.a.front(); console.log("L3 reads", q.reads.length);
    q.reads.at(-1)!.resolve(jsonResponse({ items: [] })); await turn(); // ended at once: not there any more
    q.reads[0]!.resolve(jsonResponse({ items: [{ ...friendship, friend: r.from }] })); await turn(); await turn();
    expect(q.s.text()).not.toMatch(/Tea or coffee/);
    await q.a.front(); q.reads.at(-1)!.resolve(jsonResponse({ items: [{ ...friendship, friend: r.from }] })); await turn(); await turn();
    console.log("L3 after a later list:", q.s.text());
    expect(q.s.button("Send")).toBeUndefined();
  } finally { q.end(); }
});
test("I1: the inbox's first read: newer silent refresh fails, then the older fails: a failure is said", async () => {
  const q = await requests(); const reads: Held[] = [];
  try {
    q.a.answers.set("GET /v1/friend-requests", () => { const one = deferred<Response>(); reads.push(one); return one.promise; });
    await press(q.s, "Requests"); await q.a.online(); expect(reads.length).toBe(2);
    reads[1]!.reject(new Error("offline")); await turn(); reads[0]!.resolve(no(500, "internal")); await turn();
    console.log("I1:", q.s.text()); expect(q.s.text()).toMatch(FAILED);
  } finally { q.end(); }
});
