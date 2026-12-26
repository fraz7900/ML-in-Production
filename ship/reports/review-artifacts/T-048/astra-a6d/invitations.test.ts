// Real owner and client. Model serial arrivals in replace.ts: an existing unused
// account is replaced without redeeming a code. Deletion frees the installation.
import {appOwnerFor} from "../../projects/yaarian/apps/mobile/src/session/appOwner";
import {SessionStore} from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import {memoryStorage} from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import {INSTALL_ID,KEY,ORIGINS,deferred,jsonResponse,sessionOf,flush} from "./world";
jest.mock("expo-crypto",()=>({randomUUID:jest.fn()}));
jest.mock("expo-secure-store",()=>({}));
afterEach(()=>jest.useRealTimers());
it.each(["replacement","used","deleteSame","deleteDifferent","beforeRetry"])("late delivery %s",async mode=>{
 jest.useFakeTimers({doNotFake:["setImmediate","nextTick","queueMicrotask"]});
 const storage=memoryStorage({"yaarian.installId":INSTALL_ID});
 const store=new SessionStore(storage,()=>INSTALL_ID);
 const first=deferred<void>();
 const codes=new Set(["A".repeat(16),"B".repeat(16)]);
 let live="",used=false, sent=0, firstWasAborted=false;
 const commits:string[]=[];
 const fetchImpl=async(url:string,init:RequestInit)=>{
  if(init.method==="DELETE" && url.endsWith("/account")){
   live="";
   return jsonResponse({eraseBy:"2027-01-24T00:00:00.000Z"});
  }
  const letter=++sent===1?"A":"B";
  if(letter==="A"){
   await first.promise;
   if(init.signal?.aborted){firstWasAborted=true;throw new Error("cancelled")}
  }
  if(!live && !codes.delete(new Headers(init.headers).get("Invitation-Code")??""))return jsonResponse({error:"invitation_required"},403);
  if(live && used)return new Response(JSON.stringify({error:"conflict"}),{status:409,headers:{"Existing-Account":"v".repeat(43)}});
  commits.push(letter);
  live=letter;
  return jsonResponse({...sessionOf(letter),ageAssurance:"declared"},201);
 };
 const owner=appOwnerFor(store,{origins:ORIGINS,fetchImpl});
 const auth=owner.auth;
 await auth.load();
 const form={handle:"chai_lover",declaredAdult:true,acceptedTerms:true};
 const original=auth.register(form,undefined,"A".repeat(16));
 await flush();
 expect(sent).toBe(1);
 await jest.advanceTimersByTimeAsync(10000);
 await original;
 expect(auth.getView().busy).toBe(false);
 if(mode==="beforeRetry"){first.resolve();await flush()}
 await auth.register(form,undefined,(mode==="deleteDifferent"?"B":"A").repeat(16));
 await auth.settled();
 expect(auth.token()).toBe(sessionOf("B").sessionToken);
 used=mode==="used";
 if(mode.startsWith("delete"))await auth.deleteAccount();
 first.resolve();await flush();
 const actual=[commits,codes.size,live,storage.data.has(KEY),firstWasAborted];
 if(mode==="beforeRetry")expect(actual).toEqual([["A","B"],1,"B",true,false]);
 else if(mode==="replacement")expect(actual).toEqual([["B","A"],1,"A",true,false]);
 else if(mode==="deleteDifferent")expect(actual).toEqual([["B","A"],0,"A",false,false]);
 else if(mode==="deleteSame")expect(actual).toEqual([["B"],1,"",false,false]);
 else expect(actual).toEqual([["B"],1,"B",true,false]);
});
