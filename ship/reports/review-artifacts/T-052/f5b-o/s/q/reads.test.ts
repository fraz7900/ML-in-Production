// Review only: old answers of the inbox and the search (A7m, points 401 and 416), on the real app with the real React.
// Virtual time. `held` answers come when the test says so.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no } from "../a10/app";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";

beforeEach(() => fakes());
afterEach(() => unfake());

const INBOX = "GET /v1/friend-requests";
type Held = ReturnType<typeof deferred<Response>>;
const list = (...items: unknown[]) => jsonResponse({ items });

/** The Requests tab opened; every read of the inbox waits for the test. */
async function inbox() {
  const a = await app();
  const s = await a.start();
  const reads: Held[] = [];
  a.answers.set(INBOX, () => { const one = deferred<Response>(); reads.push(one); return one.promise; });
  await press(s, "Requests");
  expect(reads).toHaveLength(1);
  const event = async (type: string, request: unknown) => { a.owner.scopes.current()!.bus.publish({ type, request } as never); await turn(); };
  return { a, s, reads, event, end: () => s.render(null) };
}

test("INBOX 1: the refresh fails, then the first, older and good answer comes: it is shown", async () => {
  const q = await inbox();
  try {
    await q.a.online();
    expect(q.reads).toHaveLength(2);
    q.reads[1]!.reject(new Error("offline")); await turn();
    q.reads[0]!.resolve(list(makeRequest())); await turn();
    console.log("INBOX 1:", q.s.text());
    expect(q.s.button("Accept")).toBeDefined();
  } finally { q.end(); }
});
test("INBOX 1b: the same with a 500 instead of a lost network", async () => {
  const q = await inbox();
  try {
    await q.a.online();
    q.reads[1]!.resolve(no(500, "internal")); await turn();
    q.reads[0]!.resolve(list(makeRequest())); await turn();
    expect(q.s.button("Accept")).toBeDefined();
  } finally { q.end(); }
});
test("INBOX 2: a request that came by an event during two overlapping reads stays, whichever read answers", async () => {
  for (const order of [[0, 1], [1, 0], [1], [0]]) {
    const q = await inbox();
    try {
      await q.event("friend.request.received", makeRequest());
      await q.a.online();
      for (const n of order) { q.reads[n]!.resolve(n === 0 ? list() : list(makeRequest())); await turn(); }
      expect([order, q.s.button("Accept") !== undefined]).toEqual([order, true]);
    } finally { q.end(); }
  }
});
test("INBOX 3: declined by the person while an older read is out: it does not come back", async () => {
  const q = await inbox();
  try {
    q.reads[0]!.resolve(list(makeRequest())); await turn();
    await q.a.online();
    q.a.answers.set(`POST /v1/friend-requests/${makeRequest().id}/actions`, () => jsonResponse({ ...makeRequest(), status: "declined" }));
    const before = q.a.sent.length;
    await press(q.s, "Decline");
    console.log("INBOX 3 sent:", q.a.lines(before));
    q.reads[1]!.resolve(list(makeRequest())); await turn();
    expect(q.s.button("Accept")).toBeUndefined();
  } finally { q.end(); }
});
test("INBOX 4: a refresh that fails: the list stays; what is said", async () => {
  const q = await inbox();
  try {
    q.reads[0]!.resolve(list(makeRequest())); await turn();
    const before = q.s.text();
    await q.a.online();
    q.reads[1]!.reject(new Error("offline")); await turn();
    console.log("INBOX 4:", q.s.text());
    expect(q.s.button("Accept")).toBeDefined();
    expect(q.s.text()).toBe(before);
  } finally { q.end(); }
});

const card = { accountId: FRIEND, handle: "calm_fox", languages: ["en"], interests: ["music"] };
const page = (...items: unknown[]) => jsonResponse({ items, nextCursor: null });
async function search() {
  const a = await app();
  const s = await a.start();
  const reads: Held[] = [];
  let hold = false;
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line) => line.startsWith("GET /v1/discovery") ? () => { if (!hold) return page(card); const one = deferred<Response>(); reads.push(one); return one.promise; } : get(line);
  await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse");
  expect(s.text()).toContain("calm_fox");
  hold = true;
  return { a, s, reads, end: () => s.render(null) };
}
test("SEARCH 1: a refresh is out, a newer Browse answers, the refresh comes last: Browse counts", async () => {
  const q = await search();
  try {
    await q.a.online(); await press(q.s, "Browse");
    expect(q.reads).toHaveLength(2);
    q.reads[1]!.resolve(page()); await turn();
    q.reads[0]!.resolve(page(card)); await turn();
    expect(q.s.text()).not.toContain("calm_fox");
  } finally { q.end(); }
});
test("SEARCH 2: Browse is out, the connection opens, Browse answers with the old list: is it read once more?", async () => {
  const q = await search();
  try {
    await press(q.s, "Browse"); await q.a.online();
    console.log("SEARCH 2: reads", q.reads.length);
    q.reads[0]!.resolve(page(card)); await turn(); await turn();
    for (const later of q.reads.slice(1)) later.resolve(page());
    await turn();
    expect(q.s.text()).not.toContain("calm_fox");
  } finally { q.end(); }
});
test("SEARCH 3: two refreshes, the newer fails, the older good one comes: it counts", async () => {
  const q = await search();
  try {
    await q.a.online(); await q.a.online();
    console.log("SEARCH 3: reads", q.reads.length);
    q.reads.at(-1)!.reject(new Error("offline")); await turn();
    q.reads[0]!.resolve(page()); await turn();
    expect(q.reads.length).toBeGreaterThan(1);
    expect(q.s.text()).not.toContain("calm_fox");
  } finally { q.end(); }
});
test("SEARCH 4: a refresh is out, Browse fails, the refresh's good answer comes: it counts", async () => {
  const q = await search();
  try {
    await q.a.online(); await press(q.s, "Browse");
    q.reads[1]!.reject(new Error("offline")); await turn();
    q.reads[0]!.resolve(page()); await turn();
    console.log("SEARCH 4:", q.s.text());
    expect(q.s.text()).not.toContain("calm_fox");
  } finally { q.end(); }
});
