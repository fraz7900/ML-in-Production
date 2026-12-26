import {app,fakes,unfake,press,turn,pass,DEL,deferred,no,ok,reach,KEY,toDelete,said,Socket} from "./app";
beforeEach(()=>fakes());
afterEach(()=>unfake());
test("call wins after 503 then server suspends the account",async()=>{
 const a=await app();const s=await a.start();
 try{
  await a.online();await toDelete(s);const p=deferred<Response>();a.answers.set(DEL,()=>p.promise);
  await press(s,"Delete for good");await a.ring();
  p.resolve(no(503,"unavailable"));await turn();await turn();
  expect(reach(s).buttons).toContain("Decline");
  a.server.barred={status:"suspended",reason:"spam",until:null};
  Socket.all.at(-1)!.onclose!();await turn();await turn();
  expect(a.count("GET /v1/account/status")).toBe(1);
  expect(a.auth.getView().barred).not.toBeNull();expect(a.auth.getView().deletion).toBe("unknown");
  console.log("after suspension",s.text(),reach(s).buttons,said.slice(-3));
  expect(s.errors).toEqual([]);expect(s.text()).toContain("We don't know");
 }finally{s.render(null)}
});
test("age at request, and a delayed answer from an older deletion",async()=>{
 let elapsed=5000;jest.spyOn(performance,"now").mockImplementation(()=>elapsed);
 const a=await app();const s=await a.start();
 try{
  a.answers.set(DEL,()=>no(503,"unavailable"));
  await a.auth.deleteAccount();await turn();elapsed+=29999;
  await a.auth.checkAccount();expect(a.auth.getView().deletion).toBe("unknown");
  const route="GET /v1/account/status";const reply=a.answers.get(route)!;
  const late=deferred<Response>();a.answers.set(route,()=>late.promise);elapsed++;
  const check=a.auth.checkAccount();await turn();
  await a.auth.deleteAccount();await turn();late.resolve(await reply());await check;
  expect(a.auth.getView().deletion).toBe("unknown");
  a.answers.set(route,reply);elapsed+=30000;await a.auth.checkAccount();await turn();
  expect(a.auth.getView().deletion).toBeNull();
  a.die(a.auth.token()!);await a.auth.checkAccount();await turn();
  expect(a.count(DEL)).toBe(2);expect(a.auth.getView().state.kind).toBe("signedOut");
 }finally{s.render(null)}
});
test("held status refusal then refusal during retry and Not now",async()=>{
 const a=await app();const s=await a.start();
 try{
  const requests=[deferred<Response>(),deferred<Response>()];
  a.answers.set(DEL,()=>requests[a.count(DEL)-1]!.promise);
  const attempt=a.auth.deleteAccount();await turn();a.die(a.auth.token()!);
  for(const p of requests){await a.auth.checkAccount();expect(a.auth.getView().deletion).toBe("sending");p.resolve(no(503,"unavailable"));await turn()}
  await attempt;expect(a.count(DEL)).toBe(2);expect(a.disk.data.has(KEY)).toBe(true);
  expect(said.filter(x=>x.includes("We don't know"))).toHaveLength(1);
  await press(s,"Not now");expect(a.auth.token()===null).toBe(true);expect(a.disk.data.has(KEY)).toBe(false);
  expect(a.count(DEL)).toBe(2);
 }finally{s.render(null)}
});
test("late 401 in unknown restarts with same key even across a remount",async()=>{
 const a=await app();const s=await a.start();a.answers.set(DEL,()=>no(429,"rate_limited"));
 await a.auth.deleteAccount();await turn();s.render(null);
 const other=await a.start();
 try{
  expect(reach(other).buttons).toContain("Not now");a.answers.set(DEL,ok);
  a.die(a.auth.token()!);await a.auth.checkAccount();await turn();
  expect(a.count(DEL)).toBe(2);expect(new Set(a.sent.filter(x=>x.line===DEL).map(x=>x.token)).size).toBe(1);
  expect(other.text()).toContain("Your account is deleted");
 }finally{other.render(null)}
});
