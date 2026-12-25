import {app,fakes,unfake,press,turn,pass,Socket,FRIEND,no,reach,DEL,ok,deferred,KEY,sessionOf} from "./app";
import {FRIENDSHIP,makeMessage} from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import {DELETE_SENTENCES} from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
beforeEach(()=>fakes());
afterEach(()=>unfake());
test("friend comes back after deletion with chat still mounted",async()=>{
 const a=await app();
 const messages="GET /v1/friendships/"+FRIENDSHIP+"/messages";
 a.good(messages,{items:[makeMessage("abc","2026-12-24T00:00:00.000Z",FRIEND)]});
 const s=await a.start();
 try{
  await a.online();await press(s,"calm_fox");
  expect(s.text()).toContain("hello abc");
  const before=a.sent.length;
  const old=Socket.all.at(-1)!;old.onclose!();
  a.good("GET /v1/friendships",{items:[]});
  a.answers.set(messages,()=>no(404,"not_found"));
  await pass(1100);expect(Socket.all.at(-1)).not.toBe(old);
  await a.online();await a.front();
  expect(s.errors).toEqual([]);
  console.log(a.lines(before),s.text().includes("hello abc"),DELETE_SENTENCES[0]);
  expect(s.text()).not.toContain("hello abc");
 }finally{s.render(null)}
});
test("a new user with a code and old events after deletion",async()=>{
 const a=await app();const s=await a.start();
 try{
  await a.online(); const oldSocket=Socket.all.at(-1)!;
  const oldScope=a.owner.scopes.current()!;
  const old=a.auth.token()!;
  const pending=deferred<Response>();a.answers.set(DEL,()=>pending.promise);
  const deleting=a.auth.deleteAccount();a.die(old);await turn();
  pending.resolve(no(503,"unavailable"));a.answers.set(DEL,ok);await deleting;await turn();
  expect(a.count(DEL)).toBe(2);expect(a.disk.data.has(KEY)).toBe(false);expect(oldSocket.closed).toBe(true);
  expect(s.text()).toContain("Your account is deleted");
  const registration=a.answers.get("POST /v1/accounts")!;
  a.answers.set("POST /v1/accounts",()=>no(403,"invitation_required"));
  const form={handle:"fresh_one",declaredAdult:true,acceptedTerms:true};
  await a.auth.register(form);await turn();expect(s.field("Invitation code")).toBeDefined();
  a.answers.set("POST /v1/accounts",registration);await a.auth.register(form,undefined,"ABCDEFGHJKMNPQRS");await turn();
  const start=a.sent.length;
  const previous=jest.fn(),current=jest.fn();
  oldScope.bus.subscribe(previous);a.owner.scopes.current()!.bus.subscribe(current);
  oldSocket.onmessage?.({data:JSON.stringify({v:1,eventId:"evt_EEEEEEEEEEEEEEEEEEEEEE",type:"chat.message",message:makeMessage("late","2026-12-24T00:00:00.000Z",FRIEND)})});
  expect(previous).toHaveBeenCalledTimes(1);expect(current).not.toHaveBeenCalled();
  await a.auth.sessionRejected(old);await turn();
  expect(a.auth.token()===sessionOf("B").sessionToken).toBe(true);
  expect(a.owner.scopes.current()===oldScope).toBe(false);expect(a.count(DEL,start)).toBe(0);
  expect(s.text()).not.toContain("Your account is deleted");expect(s.text()).not.toContain("hello late");
  expect(s.errors).toEqual([]);
 }finally{s.render(null)}
});
test("each sentence separately navigable",async()=>{
 const a=await app();const s=await a.start();
 try{
 await press(s,"Settings");await press(s,"Delete my account");
 console.log(reach(s).lives.map(line=>line.split(". ").length));
 expect(reach(s).lives.every(line=>!line.includes(". "))).toBe(true);
 }finally{s.render(null)}
});
