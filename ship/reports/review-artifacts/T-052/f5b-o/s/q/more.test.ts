// Review only (258e6b2f): where two repairs of the ordered reads meet. The real app, the real React; answers come when the test says so.
import { app, pressBack, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no } from "../a10/app";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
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
test("manual Browse overtaken by Show more must not cut the tail off page one",async()=>{
 const [A,B,C,D]=["aa_one","bb_two","cc_three","dd_four"].map((n,i)=>card(ID("GHJK"[i]!),n));
 const q=await search(()=>page("c1",fox,A,B));
 try{
 await press(q.s,"Browse");await press(q.s,"Show more");
 expect(q.reads).toHaveLength(2);
 q.reads[0].resolve(page("c2",card(ID("N"),"new_one"),fox,A));await turn();
 q.reads[1].resolve(page(null,C,D));await turn();console.log(q.s.text());
 expect(q.s.text()).toContain("bb_two");
 }finally{q.end()}
});
test("three reads: older refresh settles last after middle success and failed Show more",async()=>{
 const q=await search(()=>page("c1",fox));
 try{
 await q.a.online();await q.a.online();await press(q.s,"Show more");
 expect(q.reads).toHaveLength(3);
 q.reads[1].resolve(page("c1",fox));await turn();
 q.reads[2].reject(new Error("offline"));await turn();
 q.reads[0].reject(new Error("offline"));await turn();
 for(const r of q.reads.slice(3)){r.reject(new Error("offline"));await turn()}
 console.log(q.s.text());expect(q.s.text()).toMatch(FAILED);
 }finally{q.end()}
});
test("a late 404 from a left profile removes the card",async()=>{
 const q=await search();
 try{
 const r=deferred<Response>();q.a.answers.set("GET /v1/profiles/"+FRIEND,()=>r.promise);
 const tile=q.s.hosts().find(h=>typeof h.props.onClick==="function" && q.s.words(h).includes("calm_foxYou"))!;
 tile.props.onClick({nativeEvent:{},stopPropagation(){},preventDefault(){},persist(){}});await turn();await press(q.s,"Back");
 r.resolve(no(404,"not_found"));await turn();await turn();
 expect(q.s.text()).not.toContain("calm_fox")
 }finally{q.end()}
});
test("Android dirty edit after failure, revert, back, second visit",async()=>{
 const a=await app(); const s=await a.start();
 try{
 a.answers.set("PUT /v1/me/profile",()=>no(500,"internal"));
 await press(s,"Settings");await press(s,"Edit your profile");
 const type=async(v:string)=>{s.field("About you")!.props.onChangeText(v);await turn()};
 await type("changed");await press(s,"Save profile");expect(s.text()).toMatch(FAILED);
 await press(s,"Friends");expect(s.text()).toContain("Your changes are not saved.");
 await press(s,"Keep editing");await type("");await press(s,"Back");
 expect(s.text()).not.toContain("Your changes are not saved.");
 await press(s,"Edit your profile");await press(s,"Friends");
 expect(s.text()).not.toContain("Your changes are not saved.");expect(s.text()).toContain("Find friends");
 }finally{s.render(null)}
});
test("Android save and Back delivered in one batch cannot abandon pending save",async()=>{
 const a=await app(); const s=await a.start();
 try{
 const r=deferred<Response>();a.answers.set("PUT /v1/me/profile",()=>r.promise);
 await press(s,"Settings");await press(s,"Edit your profile");
 s.field("About you")!.props.onChangeText("hello");await turn();
 s.tap("Save profile");expect(await pressBack()).toBe(true);await turn();
 expect(a.count("PUT /v1/me/profile")).toBe(1);
 const initial=s.text();await new Promise(r=>setTimeout(r,620));
 if(initial.includes("Your changes are not saved."))await press(s,"Leave");
 console.log("before",initial,"after leave",s.text());
 expect(s.field("About you")?.props.value).toBe("hello");
 expect(s.text()).not.toContain("Your changes are not saved.");
 }finally{s.render(null)}
});
test("Android Block question is a live announcement",async()=>{
 const a=await app();const s=await a.start();
 try{await press(s,"calm_fox");await press(s,"Block");
 expect(s.text()).toContain("You won't see");
 expect(s.hosts().some(h=>h.props.accessibilityLiveRegion==="polite"&&s.words(h).includes("You won't see"))).toBe(true);
 }finally{s.render(null)}
});
