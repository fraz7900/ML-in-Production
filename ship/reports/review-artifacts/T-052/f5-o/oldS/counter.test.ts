import {AuthController} from "../../projects/yaarian/apps/mobile/src/session/authController";
import {SessionStore} from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import {ScopeOwner} from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import {SafetyOutbox,cardPlace} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import {EventBus} from "../../projects/yaarian/apps/mobile/src/events/bus";
import {memoryStorage,sessionOf} from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import {FRIEND,INSTALL_ID,ME} from "../../projects/yaarian/apps/mobile/test-support/fixtures";
const tick=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};
async function setup(accountStatus){
 const a=sessionOf("A",ME),b=sessionOf("B");
 const store=new SessionStore(memoryStorage({"yaarian.installId":INSTALL_ID,"yaarian.session":JSON.stringify(a)}),()=>INSTALL_ID);
 const scopes=new ScopeOwner({forSession:()=>({})} as never,()=>undefined);
 const timers=[];
 const auth=new AuthController(store,async()=>b,undefined,scopes,{api:{renewSession:()=>new Promise(()=>{}),deleteSession:async()=>undefined,deleteAccount:jest.fn(),accountStatus},schedule:(run,ms)=>{const t={ms,run,off:false};timers.push(t);return ()=>{t.off=true}}});
 await auth.load();return {a,b,auth,timers}
}


test("in-flight doubt timeout after signout",async()=>{
 const status=jest.fn(()=>new Promise(()=>{}));const {auth,a,timers}=await setup(status);
 const start=timers.length;
 const mark=auth.currentAsked();auth.connectionAccepted();auth.suspended(a.sessionToken,mark);
 const deadline=timers.slice(start).find(t=>!t.off&&t.ms===10000);expect(deadline).toBeDefined();
 await auth.signOut();console.log("unsettled status deadline active",!deadline.off);
 if(!deadline.off)deadline.run();await tick();expect(status).toHaveBeenCalledTimes(1);
 expect(timers.filter(t=>!t.off&&[5000,15000].includes(t.ms))).toHaveLength(0);
})
test("doubt and current refusal",async()=>{
 const status=jest.fn(()=>new Promise(()=>{}));const {auth,a}=await setup(status);
 const mark=auth.currentAsked();auth.connectionAccepted();auth.suspended(a.sessionToken,mark);
 auth.suspended(a.sessionToken,auth.currentAsked());console.log("status while barred",auth.questions?.out??auth.questionsOut);
 expect(auth.getView().barred).not.toBeNull()
})
