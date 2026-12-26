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
  const a = await app(); a.answers.set("GET /v1/friendships",()=>no(500,"internal")); a.good("GET /v1/friend-requests", { items: R });
  const posts: Held[] = []; const reads: Held[] = [];
  for (const r of R) a.answers.set(`POST /v1/friend-requests/${r.id}/actions`, () => { const one = deferred<Response>(); posts.push(one); return one.promise; });
  const s = await a.start(); await a.online(); await press(s, "Requests");
  a.answers.set("GET /v1/friendships", () => { const one = deferred<Response>(); reads.push(one); return one.promise; });
  const yes = async (n: number, i: number) => { posts[n]!.resolve(jsonResponse({ ...R[i]!, status: "accepted" })); await turn(); await turn(); };
  const list = async (n: number, ...items: unknown[]) => { reads[n]!.resolve(jsonResponse({ items })); await turn(); await turn(); };
  return { a, s, posts, reads, yes, list, end: () => s.render(null) };
}
test("no loaded list, failed read after acceptance, later return must not navigate",async()=>{
 const q=await requests();try{
 await press(q.s,"Accept");await q.yes(0,0);q.reads[0].reject(new Error("offline"));await turn();await turn();
 console.log(q.s.text());expect(q.s.text()).not.toMatch(ASKED);
 await q.a.front();await q.list(q.reads.length-1,F[0]);
 console.log(q.s.text());expect(q.s.text()).not.toMatch(ASKED);
 }finally{q.end()}
})