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


test.each(["incoming","outgoing"])("known accepted %s while reconnecting",async direction=>{
 const q=await search();try{
 q.w.list=[direction==="incoming"?theirs("accepted"):mine("accepted")];await q.visit();
 const now=q.offered();await q.back();q.w.hold=true;await q.visit();const later=q.offered();
 console.log(direction,now,later,q.s.text());expect([now,later]).toEqual([false,false])
 }finally{q.end()}
})
test("incoming pending becomes accepted",async()=>{
 const q=await search();try{
 q.w.list=[theirs("pending")];await q.visit();expect(q.offered()).toBe(false);
 q.w.list=[theirs("accepted")];await q.a.online();await q.settle();console.log(q.s.text());expect(q.offered()).toBe(false)
 }finally{q.end()}
})
