// Review only: overlapping reads of the friends and of an open chat (LoaderStore), and late events after a chat has gone.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no } from "../a10/app";
import { FRIENDSHIP, makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes());
afterEach(() => unfake());
type Held = ReturnType<typeof deferred<Response>>;
const FR = "GET /v1/friendships";
const MSG = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const friend = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const hold = (a: Awaited<ReturnType<typeof app>>, line: string) => { const reads: Held[] = []; a.answers.set(line, () => { const one = deferred<Response>(); reads.push(one); return one.promise; }); return reads; };


test("new definitive gone with older chat refresh outstanding",async()=>{
 const a=await app();const s=await a.start();
 try{
 await press(s,"calm_fox");const reads=hold(a,MSG);
 await a.front();await a.online();expect(reads.length).toBe(2);
 reads[1].resolve(no(404,"not_found"));await turn();
 reads[0].resolve(jsonResponse({items:[makeMessage("prev","2026-12-24T00:00:00.000Z",FRIEND)]}));await turn();await turn();
 console.log(s.text());expect(s.text()).toMatch(/no longer/)
 }finally{s.render(null)}
})
