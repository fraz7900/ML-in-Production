import {app,fakes,unfake,press,turn,deferred,jsonResponse,FRIEND,no} from "./app";
beforeEach(()=>fakes());afterEach(()=>unfake());
const card={accountId:FRIEND,handle:"calm_fox",languages:["en"],interests:["music"]};
const page=()=>jsonResponse({items:[card],nextCursor:null});
async function discover(){
 const a=await app(),s=await a.start();
 const get=a.answers.get.bind(a.answers);let answer=page;
 a.answers.get=(line)=>line.startsWith("GET /v1/discovery")?answer:get(line);
 await press(s,"Find friends");await press(s,"music");await press(s,"Browse");
 expect(s.text()).toContain("calm_fox");
 return {a,s,reply:(next)=>answer=next};
}
test("manual Browse pending, later refresh wins",async()=>{
 const {a,s,reply}=await discover();
 try{
 const first=deferred<Response>();reply(()=>first.promise);await press(s,"Browse");
 reply(()=>jsonResponse({items:[],nextCursor:null}));await a.online();
 expect(s.text()).not.toContain("calm_fox");
 first.resolve(page());await turn();
 expect(s.text()).not.toContain("calm_fox");
 }finally{s.render(null)}
});
test("same account opened again after a newer successful search",async()=>{
 const {a,s}=await discover();const path="GET /v1/profiles/"+FRIEND;
 try{
 const old=deferred<Response>();a.answers.set(path,()=>old.promise);
 await press(s,"calm_foxen · music");await a.online();expect(a.count(path)).toBe(1);
 await press(s,"Back");await press(s,"Browse");await press(s,"calm_foxen · music");
 await press(s,"Report");expect(s.text()).toContain("What is the problem?");
 old.resolve(no(404,"not_found"));await turn();
 expect(s.text()).toContain("What is the problem?");
 }finally{s.render(null)}
});
