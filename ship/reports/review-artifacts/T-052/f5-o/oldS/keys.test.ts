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

test.each(["active","suspended","reject","hang"])("late status %s across two sign-ins",async how=>{
 let resolve,reject,done;
 const status=jest.fn().mockReturnValueOnce(new Promise((ok,no)=>{resolve=ok;reject=no})).mockReturnValueOnce(new Promise(ok=>done=ok)).mockResolvedValue({status:"active"});
 const {a,b,auth,timers}=await setup(status);auth.connectionAccepted();const first=auth.checkAccount();
 await auth.signOut();await auth.register({handle:"nice_owl",declaredAdult:true,acceptedTerms:true});
 const mark=auth.currentAsked();auth.connectionAccepted();auth.suspended(b.sessionToken,mark);
 expect(status.mock.calls.map(c=>c[0])).toEqual([a.sessionToken,b.sessionToken]);
 if(how!=="hang"){if(how==="reject")reject(new Error("offline"));else resolve({status:how});await first}
 expect(auth.questions.out).toBe(1);
 for(let i=0;i<40;i++) auth.suspended(b.sessionToken,mark);
 expect(status).toHaveBeenCalledTimes(2);
 done({status:"active"});await tick();expect(status).toHaveBeenCalledTimes(3);
 expect(auth.questions.out).toBe(0);expect(auth.getView().barred).toBeNull();
 await auth.signOut();expect(timers.filter(t=>!t.off&&[5000,15000].includes(t.ms))).toHaveLength(0);
});
