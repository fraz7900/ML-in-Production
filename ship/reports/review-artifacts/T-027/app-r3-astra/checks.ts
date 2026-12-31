import { removalsOf } from "../src/viewmodel/unfriend";
import { wasAsked, isKnownFriend } from "../src/viewmodel/askedRequests";
const backWhileRemoving = async (a: Awaited<ReturnType<typeof app>>, reply = failed) => {
  await a.press("calm_fox");
  const finish = a.held(REMOVE, reply);
  await a.remove();
  expect(a.sent(REMOVE)).toBe(1);
  await a.press("Back");
  return finish;
};
const after404 = async (a: Awaited<ReturnType<typeof app>>, reply = failed) => {
  await a.press("calm_fox");
  const finish = a.held(REMOVE, reply);
  await a.remove();
  a.no(HISTORY,404);
  a.no(LIST,503);
  await a.reconnect();
  expect(a.sent(HISTORY)).toBe(2);
  await a.press("Back");
  return finish;
};
it("replacement while failure is visible must cancel the old notice", async () => {
  const a=await app();
  try {
    const finish=await backWhileRemoving(a);
    a.no(LIST,503);
    finish();
    await a.pass(100);
    expect(a.text()).toContain(UNKNOWN);
    a.good(LIST,{items:[FOX_AGAIN,OWL]});
    await a.reconnect();
    expect(a.buttons("calm_fox")).toHaveLength(1);
    expect(a.text()).not.toContain(REMOVED);
    expect(a.text()).not.toContain(UNKNOWN);
  } finally {a.end();}
});
it("full list and a later complete list", async () => {
  const a=await app();
  try {
    const finish=await backWhileRemoving(a);
    const items=Array.from({length:200},(_,i)=>({...OWL,id:"fshp_"+String(i).padStart(22,"H"),friend:"acct_"+String(i).padStart(22,"F")}));
    a.good(LIST,{items});
    finish();
    await a.pass(200);
    expect(a.buttons("quiet_owl")).toHaveLength(200);
    expect(a.text()).toContain(UNKNOWN);
    a.good(LIST,{items:[OWL]});
    await a.reconnect();
    expect(a.text()).toContain(REMOVED);
    expect(a.text()).not.toContain(UNKNOWN);
  } finally {a.end();}
});
it("same scope remount honors the first new complete list after temporary suspension",async()=>{
  const a=await app({},true);
  try {
    const finish=await after404(a,()=>jsonResponse({error:"rate_limited"},429));
    finish();
    await a.pass(200);
    a.scope!.suspend(true);
    a.scope!.suspend(false);
    a.good(LIST,{items:[FOX,OWL]});
    a.good(HISTORY,{items:[makeMessage("current","2026-12-26T00:00:00.000Z",FRIEND)]});
    const reads=a.sent(LIST);
    await a.again();
    expect(a.sent(LIST)).toBeGreaterThan(reads);
    expect(a.buttons("calm_fox")).toHaveLength(1);
    await a.press("calm_fox");
    await a.pass(200);
    expect(a.text()).toContain("hello current");
  } finally {a.end();}
});
it("a list begun before 404, history load, send and delayed event cannot undo the 404",async()=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const finish=a.held(REMOVE,failed);
    await a.remove();
    a.no(HISTORY,404);
    const old=a.held(LIST,()=>jsonResponse({items:[FOX,OWL]}));
    await a.reconnect();
    expect(removalsOf(a.own).get(FRIENDSHIP)?.overAt).toBeDefined();
    a.no(LIST,503);
    await a.press("Back");
    const history=a.held(HISTORY,()=>jsonResponse({items:[makeMessage("stale","2026-12-25T00:00:00.000Z",FRIEND)]}));
    await a.press("calm_fox");
    old();
    history();
    await a.pass(200);
    await a.event({type:"chat.message",message:makeMessage("late","2026-12-26T00:00:00.000Z",FRIEND)});
    await a.type("draft");
    await a.press("Send");
    expect(a.sent(HISTORY.replace("GET","POST"))).toBe(0);
    expect(a.text()).not.toContain("hello late");
    expect(a.text()).not.toContain("hello stale");
    finish();
    await a.pass(200);
    expect(a.text()).toContain(REMOVED);
  } finally {a.end();}
});
it.each([false,true])("a cached list before accepting a question does not prove removal, later refresh succeeds %s",async(refresh)=>{
  const a=await app({[LIST]:{items:[OWL]}});
  try {
    const request=makeRequest({introPromptId:"ask_song"});
    a.good(REQUESTS,{items:[request]});
    const created={...FOX,since:"2026-12-24T00:00:00.000Z",opener:{askedBy:FRIEND,introPromptId:"ask_song"}};
    a.good("POST /v1/friend-requests/"+request.id+"/actions",{...request,status:"accepted",friendship:created});
    a.no(LIST,503);
    await a.press("Requests");
    await a.press("Accept");
    await a.pass(200);
    expect(a.text()).toContain("hello abc");
    const finish=a.held(REMOVE,failed);
    await a.remove();
    await a.press("Back");
    await a.press("Friends");
    expect(a.sent(REMOVE)).toBe(1);
    const freshList=refresh?a.held(LIST,()=>jsonResponse({items:[OWL,created]})):undefined;
    finish();
    await a.pass(200);
    freshList?.();
    await a.pass(200);
    if(refresh) expect(a.buttons("calm_fox")).toHaveLength(1);
    expect(a.text()).toContain(UNKNOWN);
    expect(a.text()).not.toContain(REMOVED);
  } finally {a.end();}
});
it("revisit after profile unmount before success forgets the original friendship",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}});
  try {
    const finish=await backWhileRemoving(a,ok);
    await a.profile();
    expect(a.offered()).toBe(false);
    expect(isKnownFriend(a.own,FRIEND)).toBe(true);
    await a.press("Back");
    a.good(LIST,{items:[OWL]});
    a.no(REQUESTS,503);
    finish();
    await a.pass(200);
    await a.press("calm_fox");
    await a.pass(700);
    expect(a.offered()).toBe(true);
  } finally {a.end();}
});
it("a send from the profile during removal stays after success with no requests reread",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}});
  try {
    const finish=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    await a.profile();
    expect(a.offered()).toBe(true);
    a.good(ASK,NEW);
    await a.press(DISCOVERY_LABELS.sendRequest);
    expect(a.text()).toContain("Friend request sent.");
    a.no(REQUESTS,503);
    finish();
    await a.pass(200);
    expect(wasAsked(a.own,FRIEND)).toBe(true);
    expect(a.offered()).toBe(false);
    expect(a.text()).toMatch(/You've sent|Friend request sent/);
  } finally {a.end();}
});
it("a conflict during removal keeps the neutral notice when rereads fail",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}});
  try {
    const finish=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    await a.reconnect();
    await a.profile();
    expect(a.offered()).toBe(true);
    a.no(REQUESTS,503);
    a.answers.set(ASK,()=>jsonResponse({error:"conflict"},409));
    await a.press(DISCOVERY_LABELS.sendRequest);
    expect(a.text()).toContain(CONNECTED);
    finish();
    await a.pass(200);
    expect(a.offered()).toBe(false);
    expect(a.text()).toContain(CONNECTED);
  } finally {a.end();}
});
it("newest accepted id changes behind an old first row once per change",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD,NEW]},[LIST]:{items:[OWL]}});
  try {
    const before=a.sent(LIST);
    await a.profile();
    expect(a.sent(LIST)-before).toBe(1);
    a.good(REQUESTS,{items:[OLD,{...NEW,status:"accepted"}]});
    a.no(LIST,503);
    await a.reconnect();
    const after=a.sent(LIST);
    expect(after-before).toBe(3);
    expect(a.offered()).toBe(false);
    await a.reconnect();
    await a.pass(120000);
    expect(a.sent(LIST)-after).toBe(1);
  } finally {a.end();}
});
it("a restored friend can receive a send and the removal can be tried again",async()=>{
  const a=await app();
  try {
    const finish=await after404(a,()=>jsonResponse({error:"rate_limited"},429));
    finish();
    await a.pass(200);
    a.good(LIST,{items:[FOX,OWL]});
    a.good(HISTORY,{items:[]});
    await a.reconnect();
    await a.press("calm_fox");
    const post=HISTORY.replace("GET","POST");
    a.good(post,makeMessage("sent","2026-12-27T00:00:00.000Z",ME));
    await a.type("hello sent");
    await a.press("Send");
    expect(a.sent(post)).toBe(1);
    expect(a.text()).toContain("hello sent");
    a.good(LIST,{items:[OWL]});
    await a.remove();
    expect(a.sent(REMOVE)).toBe(2);
    expect(a.text()).toContain(REMOVED);
  } finally {a.end();}
});
it("old history closed, no list answer, timeout and a late success",async()=>{
  const a=await app();
  try {
    const finish=await after404(a,ok);
    a.held(LIST,failed);
    a.no(HISTORY,503);
    await a.press("calm_fox");
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    await a.press("Settings");
    await a.press("Friends");
    finish();
    await a.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    expect(a.buttons("calm_fox")).toHaveLength(0);
  } finally {a.end();}
});
it("successful requests read before a late older list and a 204, followed by failed reads",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}});
  try {
    const finish=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    const stale=a.held(REQUESTS,()=>jsonResponse({items:[OLD]}));
    await a.profile();
    a.good(REQUESTS,{items:[NEW,OLD]});
    await a.reconnect();
    expect(a.text()).toContain("You've sent");
    stale();
    await a.pass(200);
    a.no(REQUESTS,503);
    finish();
    await a.pass(200);
    expect(a.text()).toContain("You've sent");
    expect(a.offered()).toBe(false);
  } finally {a.end();}
});
it("another sign-in does not inherit a replay or read started in the old scope",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}},true);
  const finish=await backWhileRemoving(a,ok);
  const stale=a.held(REQUESTS,()=>jsonResponse({items:[NEW]}));
  await a.profile();
  a.end();
  a.scope!.close();
  const b=await app({[LIST]:{items:[OWL]}},true);
  try {
    await b.profile();
    const reads=b.sent(LIST);
    stale();
    finish();
    await b.pass(300);
    expect(b.sent(LIST)).toBe(reads);
    expect(b.offered()).toBe(true);
    expect(wasAsked(b.scope!,FRIEND)).toBe(false);
    expect(removalsOf(b.scope!).size).toBe(0);
  } finally {b.end();}
});
