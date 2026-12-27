
import { Notice } from "../../projects/yaarian/apps/mobile/src/ui/kit";
test("notice default and split",async()=>{
 for(const split of [false,true]){
 const mountText=(text)=>mount(React.createElement(Notice,{text,live:true,separateLines:split}))
 const lines=(a)=>a.drawn(true).filter(e=>e.type===Text&&e.props.accessibilityLiveRegion==="polite").map(e=>e.words)
 const blank=mountText(null);expect(lines(blank)).toEqual(split?["","",""]:[""]);blank.unmount()
 const named=mountText("a\nb\nc");expect(lines(named)).toEqual(split?["a","b","c"]:["a\nb\nc"]);named.unmount()
 }
})
test("Android same message timeout and return",async()=>{
 const q=await phoneApp(),post=deferred<Response>();try{
 q.answers.set(reports,()=>post.promise);await openChat(q);await press(q.app,"Report message")
 await press(q.app,"Spam or scam");await press(q.app,"Send report");expect(q.sent).toContain(reports)
 await q.app.pass(31000);post.resolve(ok());await q.app.pass()
 const live=()=>q.app.drawn().filter(x=>x.type===Text&&x.props.accessibilityLiveRegion==="polite"&&x.words===REPORT_THANKS_TEXT).length
 const before=live();await press(q.app,"Back");expect([before,live()]).toEqual([1,0])
 }finally{q.app.unmount()}
})
test("acceptance via actual conflict read",async()=>{
 const q=await phoneApp();try{
 await q.browse();await q.visit()
 q.answers.set(SEND,()=>jsonResponse({error:"conflict"},409));q.data(LIST,{items:[request(FRIEND,ME,"accepted")]})
 await press(q.app,OFFER);expect(q.sent).toContain(SEND);expect(action(q.app,OFFER)).toBeUndefined()
 await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING)
 }finally{q.app.unmount()}
})
test("profile known incoming becomes accepted",async()=>{
 const q=await phoneApp();try{
 q.data(LIST,{items:[request(FRIEND,ME)]});await q.browse();await q.visit();expect(q.app.text()).toContain("They've already asked")
 q.data(LIST,{items:[request(FRIEND,ME,"accepted")]});await q.online();expect(action(q.app,OFFER)).toBeUndefined()
 await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING);expect(q.app.text()).not.toContain("Answer under Requests")
 }finally{q.app.unmount()}
})
test("post suspended and replaced, old late failure cannot release replacement",async()=>{
 const q=await phoneApp(),first=deferred<Response>(),next=deferred<Response>();try{
 q.answers.set(SEND,()=>first.promise);await q.browse();await q.visit();await press(q.app,OFFER)
 const {auth,scopes}=q.owner;const scope=scopes.current()
 q.data("GET /v1/account/status",{status:"suspended",until:null,reason:"spam"});auth.suspended(auth.token()!,auth.currentAsked());await q.app.pass()
 q.data("GET /v1/account/status",{status:"active"});await auth.checkAccount();await q.app.pass()
 q.answers.set(SEND,()=>next.promise);await q.browse();await q.visit();await press(q.app,OFFER);expect(q.sent.filter(k=>k===SEND)).toHaveLength(2)
 first.reject(new Error("late"));await q.app.pass();expect(wasAsked(scope,FRIEND)).toBe(true)
 next.reject(new Error("failed"));await q.app.pass();expect(wasAsked(scope,FRIEND)).toBe(false);expect(action(q.app,OFFER)).toBeDefined()
 }finally{q.app.unmount()}
})

