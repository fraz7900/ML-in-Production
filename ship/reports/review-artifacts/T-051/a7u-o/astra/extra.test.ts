import {AuthController} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/session/authController";
import {SessionStore} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/session/sessionStore";
import {ScopeOwner} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/sync/sessionScope";
import {SafetyOutbox,cardPlace} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import {EventBus} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/events/bus";
import {memoryStorage,sessionOf} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/storageFakes";
import {FRIEND,INSTALL_ID,ME} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
const tick=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};
async function setup(accountStatus){
 const a=sessionOf("A",ME),b=sessionOf("B");
 const store=new SessionStore(memoryStorage({"yaarian.installId":INSTALL_ID,"yaarian.session":JSON.stringify(a)}),()=>INSTALL_ID);
 const scopes=new ScopeOwner({forSession:()=>({})} as never,()=>undefined);
 const timers=[];
 const auth=new AuthController(store,async()=>b,undefined,scopes,{api:{renewSession:()=>new Promise(()=>{}),deleteSession:async()=>undefined,deleteAccount:jest.fn(),accountStatus},schedule:(run,ms)=>{const t={ms,run,off:false};timers.push(t);return ()=>{t.off=true}}});
 await auth.load();return {a,b,auth,timers}
}
test("662: old account's hanging status must not swallow new account doubt",async()=>{
 let release;const held=new Promise(r=>release=r);
 const status=jest.fn().mockReturnValueOnce(held).mockResolvedValue({status:"suspended",until:null,reason:"spam"});
 const {auth,a,b}=await setup(status);
 const first=auth.checkAccount();
 await auth.signOut();await auth.register({handle:"nice_owl",declaredAdult:true,acceptedTerms:true});
 expect(auth.getView().state.session.sessionToken).toBe(b.sessionToken);
 const mark=auth.currentAsked();auth.connectionAccepted();auth.suspended(b.sessionToken,mark);
 release({status:"active"});await first;await tick();
 expect(status).toHaveBeenCalledTimes(2);expect(auth.getView().barred).not.toBeNull()
});
test("normal sign out cancels doubt retry",async()=>{
 const {a,auth,timers}=await setup(jest.fn().mockRejectedValue(new Error("offline")));
 const mark=auth.currentAsked();auth.connectionAccepted();auth.suspended(a.sessionToken,mark);await tick();
 const retry=timers.find(t=>!t.off&&t.ms===5000);expect(retry).toBeDefined();
 await auth.signOut();expect(retry.off).toBe(true)
});
test("579: closing a practice report preserves unrelated chat drafts",()=>{
 const o=new SafetyOutbox({block:jest.fn(),report:jest.fn()},new EventBus());
 o.setDraftFor(FRIEND,"chat\0m1","first");o.setDraftFor(FRIEND,"chat\0m2","second");
 o.setDraftFor(FRIEND,"profile\0","practice");o.draftShownAt(FRIEND,cardPlace("r1"));
 o.giveUpDraft(FRIEND,cardPlace("r1"));
 expect(o.draftFor(FRIEND,"profile\0")).toBe("");
 expect(o.draftFor(FRIEND,"chat\0m1")).toBe("first");expect(o.draftFor(FRIEND,"chat\0m2")).toBe("second")
});
