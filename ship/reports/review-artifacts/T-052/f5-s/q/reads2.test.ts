// Review only: overlapping reads of the friends and of an open chat (LoaderStore), and late events after a chat has gone.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no } from "../a10/app";
import { FRIENDSHIP, makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes());
afterEach(() => unfake());
type Held = ReturnType<typeof deferred<Response>>;
const FR = "GET /v1/friendships";
const MSG = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const friend = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const hold = (a: Awaited<ReturnType<typeof app>>, line: string) => { const reads: Held[] = []; a.answers.set(line, () => { const one = deferred<Response>(); reads.push(one); return one.promise; }); return reads; };

test("FRIENDS 1: the newer read fails, then the older good one comes: it is shown", async () => {
  const a = await app(); const reads = hold(a, FR); const s = await a.start();
  try {
    await a.online(); console.log("FRIENDS reads", reads.length); expect(reads.length).toBeGreaterThan(1);
    reads.at(-1)!.reject(new Error("offline")); await turn();
    reads[0]!.resolve(jsonResponse({ items: [friend] })); await turn(); await turn();
    console.log("FRIENDS 1:", s.text()); expect(s.text()).toContain("calm_fox");
  } finally { s.render(null); }
});
test("FRIENDS 2: the newer good one first, then the older empty one: the newer stays", async () => {
  const a = await app(); const reads = hold(a, FR); const s = await a.start();
  try {
    await a.online(); expect(reads.length).toBeGreaterThan(1);
    reads.at(-1)!.resolve(jsonResponse({ items: [friend] })); await turn();
    reads[0]!.resolve(jsonResponse({ items: [] })); await turn(); await turn();
    expect(s.text()).toContain("calm_fox");
  } finally { s.render(null); }
});
test("CHAT 1: the newer read fails, then the older good one comes: it is shown", async () => {
  const a = await app(); const reads = hold(a, MSG); const s = await a.start();
  try {
    await press(s, "calm_fox"); await a.online(); console.log("CHAT reads", reads.length); expect(reads.length).toBeGreaterThan(1);
    reads.at(-1)!.reject(new Error("offline")); await turn();
    reads[0]!.resolve(jsonResponse({ items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] })); await turn(); await turn();
    console.log("CHAT 1:", s.text()); expect(s.text()).toContain("hello abc");
  } finally { s.render(null); }
});
test("CHAT 2: a message event during two reads stays, whichever answers", async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const a = await app(); const reads = hold(a, MSG); const s = await a.start();
    try {
      await press(s, "calm_fox"); await a.online();
      a.owner.scopes.current()!.bus.publish({ type: "chat.message", message: makeMessage("evt", "2026-12-24T00:00:02.000Z", FRIEND) } as never); await turn();
      for (const n of order) { (n === 0 ? reads[0]! : reads.at(-1)!).resolve(jsonResponse({ items: [] })); await turn(); }
      expect(s.text()).toContain("hello evt");
    } finally { s.render(null); }
  }
});
test("CHAT 3 (402): after the chat has gone, a late read, a late event and a late send bring nothing back", async () => {
  const a = await app(); const reads = hold(a, MSG); const s = await a.start();
  try {
    await press(s, "calm_fox"); reads[0]!.resolve(jsonResponse({ items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] })); await turn();
    await press(s, "Report"); a.good(FR, { items: [] }); await a.online(); await turn();
    for (const one of reads.slice(1)) one.resolve(jsonResponse({ items: [makeMessage("late", "2026-12-24T00:00:01.000Z", FRIEND)] }));
    a.owner.scopes.current()!.bus.publish({ type: "chat.message", message: makeMessage("evt", "2026-12-24T00:00:02.000Z", FRIEND) } as never);
    await turn(); await turn();
    const { LoaderStore } = require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/hooks/loaderStore"); void LoaderStore; void no;
    console.log("CHAT 3:", s.text()); expect(s.text()).not.toMatch(/hello|calm_fox/);
  } finally { s.render(null); }
});
