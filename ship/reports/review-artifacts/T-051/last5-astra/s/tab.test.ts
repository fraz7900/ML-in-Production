// Review only (258e6b2f): where two repairs of the ordered reads meet. The real app, the real React; answers come when the test says so.
import { app, pressBack, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no } from "../a10/app";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes("android"));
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
test("Android save and Back delivered in one batch cannot abandon pending save",async()=>{
 const a=await app(); const s=await a.start();
 try{
 const r=deferred<Response>();a.answers.set("PUT /v1/me/profile",()=>r.promise);
 await press(s,"Settings");await press(s,"Edit your profile");
 s.field("About you")!.props.onChangeText("hello");await turn();
 s.tap("Save profile");s.tap("Friends");await turn();
 expect(a.count("PUT /v1/me/profile")).toBe(1);
 const initial=s.text();await new Promise(r=>setTimeout(r,620));
 if(initial.includes("Your changes are not saved."))await press(s,"Leave");
 console.log("before",initial,"after leave",s.text());
 expect(s.field("About you")?.props.value).toBe("hello");
 expect(s.text()).not.toContain("Your changes are not saved.");
 }finally{s.render(null)}
});
