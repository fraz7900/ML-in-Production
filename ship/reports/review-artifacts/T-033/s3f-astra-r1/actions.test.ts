const {mountShimmed}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/test-support/reactShim");
jest.mock("react",()=>jest.requireActual("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/test-support/reactShim").shimmedReact(jest.requireActual("react")));
jest.mock("expo-crypto",()=>({randomUUID:jest.fn()}));
jest.mock("expo-secure-store",()=>({}));
const {SafetyPanel}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/src/ui/ReportPanel");
const {SettingsScreen}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/src/screens/SettingsScreen");
const {CallSettingsWriter}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/src/session/callSettingsWriter");
const {callRuntimeFor}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/src/calls/callScope");
const {app}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/test-support/pr200");
const {sessionOf,deferred}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/test-support/storageFakes");
const {FRIEND,ME,jsonResponse}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/test-support/fixtures");
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function all(tree){return Array.isArray(tree)?tree.flatMap(all):tree?.props?[tree.props,...all(tree.props.children)]:[]}
const foreign=()=>new Response("login",{status:401});
async function setup(reply){
 const h=app({seed:sessionOf("A"),reply:async r=>r.url.endsWith("/renew")?foreign():reply(r)});
 await h.auth.load(); await flush();
 const scope=h.owner.current();
 const controller=callRuntimeFor(scope,{selfId:ME,environment:null,native:{}}).controller;
 const panel=mountShimmed(SafetyPanel,{api:scope.api,target:{context:"profile",accountId:FRIEND},blockPeer:id=>controller.blockPeer(id),onBlocked:jest.fn()});
 const tap=label=>all(panel.render()).find(p=>p.label===label).onPress();
 const report=()=>{tap("Report");tap("Harassment");tap("Send report")};
 return {h,api:scope.api,tap,report,allNotices:()=>all(panel.render()).map(p=>p.text).join(" "),notice:()=>all(panel.render()).find(p=>p.text!=null)?.text};
}
test("individual errors are visible",async()=>{
 const p=await setup(foreign);
 p.tap("Block");await flush();expect(p.notice()).toMatch(/don't know if this person is blocked/);
 p.report();await flush();expect(p.allNotices()).toMatch(/Can't reach/);
 expect(p.h.auth.getView().state.kind).toBe("signedIn");
 expect(p.h.sent.filter(r=>/blocks$|reports$/.test(r.url))).toHaveLength(2);
});
test.each(["401","offline"])("same screen: report confirmation does not hide block failure (%s)",async(mode)=>{
 const block=deferred(), report=deferred();
 const p=await setup(r=>r.url.endsWith("/blocks")?block.promise:report.promise);
 p.report();p.tap("Block");await flush();
 expect(p.h.sent.filter(r=>/blocks$|reports$/.test(r.url))).toHaveLength(2);
 if(mode==="401")block.resolve(foreign());else block.reject(new Error("offline"));
 for(let i=0;i<40;i++)await Promise.resolve();
 expect(p.notice()).toMatch(/don't know if this person is blocked/);
 report.resolve(new Response(null,{status:204}));await flush();
 expect(p.notice()).toMatch(/don't know if this person is blocked/);
});
test("parked calls off, failed PUT shows error and retains last confirmation",async()=>{
 const p=await setup(r=>r.method==="GET"?jsonResponse({receiveCalls:true,quietHours:null},200):foreign());
 const view=mountShimmed(SettingsScreen,{api:p.api,writer:new CallSettingsWriter(p.api)});
 view.render();await flush();
 const toggle=()=>all(view.render()).find(p=>p.accessibilityLabel==="Receive calls");
 expect(toggle().value).toBe(true);
 toggle().onValueChange(false);await flush();
 expect(p.h.sent.filter(r=>r.method==="PUT")).toHaveLength(1);
 expect(toggle().value).toBe(true);
 expect(all(view.render()).find(p=>p.text!=null)?.text).toMatch(/Can't reach/);
});
test.each(["catalog","register"])("public %s stalled 401 body",async(kind)=>{
 const {ApiClient}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/src/api/client");
 const {INSTALL_ID}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/test-support/fixtures");
 const {buildRegisterRequest}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/apps/mobile/src/viewmodel/register");
 jest.useFakeTimers();
 try {
 const text=jest.fn(()=>new Promise(()=>{}));
 const api=new ApiClient({baseUrl:"https://api.example.test",getToken:()=>null,fetchImpl:async()=>({status:401,ok:false,text})});
 const request=kind==="catalog"?api.getCatalog():api.register(buildRegisterRequest({handle:"chai_lover",declaredAdult:true,acceptedTerms:true},INSTALL_ID));
 let state="pending";
 request.then(()=>state="success",error=>state=error.code);
 await jest.advanceTimersByTimeAsync(11000);
 expect(text).toHaveBeenCalled();
 expect(state).toBe("network");
 } finally {jest.useRealTimers()}
});
