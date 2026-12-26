// Review O, A7u: orders of the asked memory that the older probes do not hold (F-T-054-73, 146, 147).
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, PROFILE, no } from "../opus/a10/app";
import { makeRequest } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";
import { SessionScope } from "../../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { EventBus } from "../../../projects/yaarian/apps/mobile/src/events/bus";
import { canForgetAsked, clearAskedRequests, finishSendingAsked, nextAskedReadSeq, startSendingAsked, wasAsked } from "../../../projects/yaarian/apps/mobile/src/viewmodel/askedRequests";
beforeEach(() => fakes("android"));
afterEach(() => unfake());
type Held = ReturnType<typeof deferred<Response>>;
const CARD = { accountId: FRIEND, handle: "quiet_owl", languages: ["en"], interests: ["music"] };
const ME = PROFILE.accountId as never;
const mine = (status: string) => makeRequest({ from: ME, to: FRIEND as never, status: status as never });
const theirs = (status: string) => makeRequest({ from: FRIEND as never, to: ME, status: status as never });
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
const SEND = "Send friend request"; const L = "GET /v1/friend-requests"; const P = "POST /v1/friend-requests";

async function search() {
  const a = await app(); const w = { list: [] as unknown[], hold: false }; const reads: { sampled: unknown[]; held: Held }[] = [];
  a.good("GET /v1/friendships", { items: [] }); a.good(`GET /v1/profiles/${FRIEND}`, CARD);
  a.answers.set(L, () => { if (!w.hold) return jsonResponse({ items: w.list }); const held = deferred<Response>(); reads.push({ sampled: w.list, held }); return held.promise; });
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line: string) => (line.startsWith("GET /v1/discovery") ? () => jsonResponse({ items: [CARD], nextCursor: null }) : get(line));
  const s = await a.start(); await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse");
  const settle = async () => { for (let k = 0; k < 4; k += 1) await turn(); };
  const visit = async () => { (s.hosts().find((h: any) => typeof h.props.onClick === "function" && s.words(h).includes("quiet_owlYou"))!.props as any).onClick(event); await settle(); };
  return { a, s, w, reads, visit, settle, offered: () => s.button(SEND) !== undefined, back: async () => { await press(s, "Back"); await settle(); }, end: () => s.render(null) };
}

test("N1 a list says the request stands while its answer is lost: is the hello offered again?", async () => {
  const q = await search(); try {
    const post = deferred<Response>(); q.a.answers.set(P, () => post.promise);
    await q.visit(); await press(q.s, SEND); await q.settle();
    q.w.list = [mine("pending")]; await q.a.online(); await q.settle(); const known = q.s.text().includes("You've sent a request.") || q.offered();
    post.reject(new Error("offline")); await q.settle(); const open = q.offered(); await q.back();
    q.w.hold = true; await q.visit(); const next = q.offered();
    console.log("N1 list read while sending", known, "| offered after the lost answer", open, "| next visit while the list loads", next);
  } finally { q.end(); }
});
test("N2 their request arrives while mine is going out, mine is refused as conflict, theirs is withdrawn", async () => {
  const q = await search(); try {
    const post = deferred<Response>(); q.a.answers.set(P, () => post.promise);
    await q.visit(); await press(q.s, SEND); q.w.list = [theirs("pending")]; await q.a.online(); await q.settle();
    post.resolve(no(409, "conflict")); await q.settle(); const stands = [q.offered(), q.s.text().includes("They've already asked you.")];
    q.w.list = [theirs("cancelled")]; await q.a.online(); await q.settle(); const gone = q.offered(); await q.back(); await q.visit();
    console.log("N2", stands, gone, q.offered()); expect([stands, gone, q.offered()]).toEqual([[false, true], true, true]);
  } finally { q.end(); }
});
test("N3 failure, leave, visit again, send again, success: one hello each time, then none", async () => {
  const q = await search(); try {
    let n = 0; q.a.answers.set(P, () => { n += 1; if (n === 1) return no(500, "internal"); q.w.list = [mine("pending")]; return jsonResponse(mine("pending"), 201); });
    await q.visit(); await press(q.s, SEND); await q.settle(); const failed = q.offered(); await q.back(); await q.visit(); const again = q.offered();
    await new Promise((r) => setTimeout(r, 700)); await press(q.s, SEND); await q.settle(); const after = q.offered(); await q.back(); q.w.hold = true; await q.visit();
    console.log("N3", failed, again, after, q.offered(), "posts", n); expect([failed, again, after, q.offered(), n]).toEqual([true, true, false, false, 2]);
  } finally { q.end(); }
});
test("N4 a suspension that comes and goes, and a sign-out, during a send", () => {
  const made: object[] = []; const pin = () => { const one = {}; made.push(one); return one as never; };
  const scope = new SessionScope({ api: {} as never, bus: new EventBus(), pin });
  const own = () => { const api = scope.api; return scope.owned("askedRequests", () => ({ close: () => clearAskedRequests(api), finish: () => Promise.resolve() })); };
  const old = scope.api; own(); startSendingAsked(old, FRIEND as never); scope.suspend(true);
  expect(wasAsked(old, FRIEND as never)).toBe(false); finishSendingAsked(old, FRIEND as never, true); expect(wasAsked(old, FRIEND as never)).toBe(false);
  scope.suspend(false); expect(scope.api).not.toBe(old); expect(own()).not.toBeNull();
  startSendingAsked(scope.api, FRIEND as never); expect(canForgetAsked(scope.api, FRIEND as never, nextAskedReadSeq(scope.api))).toBe(false);
  const last = scope.api; scope.close(); finishSendingAsked(last, FRIEND as never, true); expect(wasAsked(last, FRIEND as never)).toBe(false);
});
