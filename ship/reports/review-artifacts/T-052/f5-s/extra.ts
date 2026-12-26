
import {CoveredContext} from "../../projects/yaarian/apps/mobile/src/ui/Underneath";
test.each(["timeout","paired"])("real report receipts %s",async mode=>{
 const count=spy(),q=await phoneApp(),posts=[deferred<Response>(),deferred<Response>()];let i=0
 try{
 q.answers.set(reports,()=>posts[i++].promise);await openChat(q)
 for(let n=0;n<(mode==="paired"?2:1);n++){
 await press(q.app,"Report message",n);field(q.app).onChangeText!("text"+n);await q.app.pass();await press(q.app,"Harassment");await press(q.app,"Send report")
 expect(i).toBe(n+1)
 if(mode==="paired")await press(q.app,"Back")
 if(!n)await q.app.pass(31000)
 }
 posts[0].resolve(ok());await q.app.pass();const first=count();console.log(mode,first,q.app.text())
 if(mode==="paired")posts[1].resolve(ok());else await press(q.app,"Back")
 await q.app.pass();console.log(mode,count(),q.app.text())
 expect([first,count()]).toEqual([1,mode==="paired"?2:1])
 }finally{q.app.unmount()}
})
test("no words lost when a sent draft was erased and retyped in another profile form",async()=>{
 const box=new SafetyOutbox({} as never,new EventBus())
 const k="profile\0",r={kind:"report",report:{targetAccountId:FRIEND,context:"profile",category:"harassment",text:"same"}}
 box.setDraftFor(FRIEND,k,"same");box.draftShownAt(FRIEND,"card r1",k);box.started(r)
 box.setDraftFor(FRIEND,k,"");box.draftShownAt(FRIEND,"card r1",k);box.setDraftFor(FRIEND,k,"same")
 box.sent(r,true);expect([box.draftFor(FRIEND,k),box.draft(FRIEND)]).toEqual(["same","same"])
})
test("identical replacement while card collapsed survives Close",()=>{
 const box=new SafetyOutbox({} as never,new EventBus())
 box.setDraftFor(FRIEND,"profile\0","same");box.draftShownAt(FRIEND,"card r1","profile\0")
 box.setDraftFor(FRIEND,"chat\0m2","same");box.giveUpDraft(FRIEND,"card r1")
 expect(box.draft(FRIEND)).toBe("same")
})
import {safetyOutboxFor} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
const spy=()=>{jest.replaceProperty(Platform,"OS","ios");const sp=jest.spyOn(AccessibilityInfo,"announceForAccessibilityWithOptions").mockImplementation(()=>undefined);sp.mockClear();return ()=>sp.mock.calls.filter(([t])=>t===REPORT_THANKS_TEXT).length}
const ok=()=>new Response(null,{status:204})
const reports="POST /v1/reports"
test.each(["pending","failed"])("known friend revisit, list %s",async mode=>{
 const q=await phoneApp();try{
 q.data(LIST,{items:[request(FRIEND,ME,"accepted")]});await q.browse();await q.visit();await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING)
 await press(q.app,"Go back");await press(q.app,"Back")
 q.answers.set(LIST,()=>mode==="pending"?deferred<Response>().promise:jsonResponse({error:"internal"},500))
 await q.visit();expect(action(q.app,OFFER)).toBeUndefined();await press(q.app,"Block")
 expect(q.app.text()).toContain(CHAT_WARNING)
 }finally{q.app.unmount()}
})
test.each(["same","other","edit","return","inflight"])("advice and receipts %s",async mode=>{
 const count=spy();const q=await phoneApp();const post=deferred<Response>()
 try{
 q.answers.set(reports,()=>post.promise);await openChat(q)
 await press(q.app,"Report message");field(q.app).onChangeText!("xxx");await q.app.pass();await press(q.app,"Harassment");await press(q.app,"Send report")
 expect(q.sent).toContain(reports)
 if(mode==="inflight"||mode==="other"){
 if(mode==="other"){await press(q.app,"Back");await press(q.app,"Report message",1)}
 await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING)
 expect(q.app.text().includes(REPORT_FIRST)).toBe(mode==="other");return}
 if(mode==="same"){await press(q.app,"Back");await press(q.app,"Report message")}
 post.resolve(ok());await q.app.pass()
 if(mode==="same"){
 const first=count();const said=q.app.text().includes(REPORT_THANKS_TEXT)
 await press(q.app,"Back");console.log("reopened",first,said,count(),q.app.text())
 expect(count()).toBe(1);return}
 expect(q.app.text()).toContain(REPORT_THANKS_TEXT)
 if(mode==="edit"){field(q.app).onChangeText!("extra");await q.app.pass()}
 if(mode==="return"){await press(q.app,"Back");await press(q.app,"Report message")}
 await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING);expect(q.app.text()).not.toContain(REPORT_FIRST)
 }finally{q.app.unmount()}
})
test("two distinct receipts in a row",async()=>{
 const count=spy();const q=await phoneApp()
 try{
 const box=safetyOutboxFor(q.owner.scopes.current()!)!
 for(const messageId of ["m1","m2"]){
 box.sent({kind:"report",report:{context:"chat",category:"harassment",targetAccountId:FRIEND,messageId}},true);await q.app.pass();expect(q.app.text()).toContain(REPORT_THANKS_TEXT)}
 expect(count()).toBe(2)
 }finally{q.app.unmount()}
})
test("cover remains silent",async()=>{
 const count=spy();const a=mount(React.createElement(CoveredContext.Provider,{value:()=>true},React.createElement(LateReportThanks,{text:REPORT_THANKS_TEXT})))
 try{await a.pass();expect(count()).toBe(0)}finally{a.unmount()}
})
test.each(["success","refusal"])("same words retyped on different message before %s",async mode=>{
 const q=await phoneApp();const post=deferred<Response>();try{
 q.answers.set(reports,()=>post.promise);await openChat(q);await press(q.app,"Report message")
 field(q.app).onChangeText!("abc");await q.app.pass();await press(q.app,"Harassment");await press(q.app,"Send report");await press(q.app,"Back")
 await press(q.app,"Report message",1);const inherited=field(q.app).value;field(q.app).onChangeText!("");await q.app.pass();field(q.app).onChangeText!("abc");await q.app.pass();await press(q.app,"Back")
 post.resolve(mode==="success"?ok():jsonResponse({error:"invalid_request"},400));await q.app.pass()
 if(mode==="refusal")await press(q.app,"Close")
 const box=safetyOutboxFor(q.owner.scopes.current()!)!;const fallback=box.draft(FRIEND);await press(q.app,"Report message",1)
 console.log("draft",mode,inherited,field(q.app).value,fallback)
 expect([field(q.app).value,fallback]).toEqual(["abc","abc"])
 }finally{q.app.unmount()}
})
test("older list from another profile versus confirmed list then send failure",async()=>{
 const first=deferred<any>(),post=deferred<any>();let i=0
 const api={getProfile:async()=>CARD,listFriendRequests:()=>++i===1?first.promise:Promise.resolve({items:i===2?[]:[request()]}),sendFriendRequest:()=>post.promise}
 const render=(resyncs:number)=>React.createElement(ProfileScreen,{api,profile:CARD,own:CARD,onBack:jest.fn(),resyncs})
 let refresh
 function Second(){const [n,set]=React.useState(0);refresh=()=>set(1);return render(n)}
 const a=mount(render(0));await a.pass();const b=mount(React.createElement(Second))
 try{await b.pass();await press(b,OFFER);refresh();await b.pass();expect(i).toBe(3)
 post.reject(new Error("lost"));await b.pass();first.resolve({items:[]});await a.pass();await b.pass()
 console.log("after stale",a.text(),b.text());expect([!!action(a,OFFER),!!action(b,OFFER)]).toEqual([false,false])}finally{a.unmount();b.unmount()}
})

