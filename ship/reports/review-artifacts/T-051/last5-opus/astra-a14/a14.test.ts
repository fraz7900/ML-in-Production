import {mount} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/realApp/mount";
import * as React from "react";
import {AppState} from "react-native";
import {ServerEvent,ServerEventV2} from "@yaarian/shared";
import {SignedInApp} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/SignedInApp";
import {ApiClient} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/api/client";
import {ME, FRIEND, FRIENDSHIP, TOKEN, makeRequest, jsonResponse} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import {sessionOf} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import {INTRO_PROMPTS, ProfileUpdate, Friendship, DisplayHandle, tidyBio} from "@yaarian/shared";
import {openerLine} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/chat";
import {parseServerFrame,parseServerFrameV2} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/events/serverEvents";
import {validateBioDraft,buildProfileUpdate} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/profileSetup";
let app;
const nativeSocket=globalThis.WebSocket;
afterEach(()=>{globalThis.WebSocket=nativeSocket});
beforeEach(()=>jest.useFakeTimers());
afterEach(()=>{app?.unmount();app=undefined;jest.useRealTimers();jest.restoreAllMocks()});
const click=(label:string)=>app.find(label,one=>typeof one.type==="string"&&one.touchable&&one.words===label&&typeof one.props.onClick==="function").props.onClick({nativeEvent:{},persist(){},preventDefault(){},stopPropagation(){}});
const tap=async(label:string)=>{click(label);await app.pass()};
const field=()=>app.find("About",one=>typeof one.type==="string"&&one.props.accessibilityLabel==="About you"&&typeof one.props.onChangeText==="function").props;
const waitFor=()=>{let go;const promise=new Promise(r=>go=r);return {promise,go}};
const catalog={languages:["en","ur"], interests:["music"]};
const card={accountId:FRIEND,handle:"quiet_owl",languages:["en"], interests:["music"]};
const opener={askedBy:FRIEND,introPromptId:"ask_tea"};
const fresh={id:FRIENDSHIP,friend:FRIEND,friendHandle:"quiet_owl",since:"2026-12-25T10:00:00.000Z",opener};
const base="https://api.example.test";
async function start(opts:any={}) {
 const w={accepted:false,reads:0,posts:[],puts:[],gets:[],bio:"Old words",listed:[],liveBio:"Old words",...opts};
 const states=[];
 jest.spyOn(AppState,"addEventListener").mockImplementation((event,cb)=>{if(event==="change")states.push(cb);return {remove(){}}});
 w.returned=async()=>{for(const cb of states)cb("active");await app.pass()};
 const fetchImpl=async(url,init)=>{
  const path=url.slice(base.length).split("?")[0];
  const post=init.body?JSON.parse(init.body):null;
  const req=makeRequest({introPromptId:"ask_tea",status:w.accepted?"accepted":"pending"});
  if(path==="/v1/catalog")return jsonResponse(catalog);
  if(path==="/v1/blocks"){w.posts.push(post);return new Response(null,{status:204})}
  if(path==="/v1/me/profile"){
    if(post){w.puts.push(post);if(w.fail)return jsonResponse({error:"internal"},500);if("bio" in post)w.bio=post.bio}
    return jsonResponse({...card,accountId:ME,handle:"test_me",...(w.bio?{bio:w.bio}:{}),novel:"hidden"})
  }
  if(path==="/v1/friend-requests"&&!post)return jsonResponse({items:[req]});
  if(path.endsWith("/actions")){
    w.accepted=true;if(w.hold)await w.hold.promise;
    return jsonResponse({...req,status:"accepted"})
  }
  if(path==="/v1/friendships"){
    const list=w.accepted&&!w.gone?[...w.listed,{...fresh,opener:{...opener,novel:"hidden"}}]:w.listed;
    if(w.accepted&&++w.reads===2){
      if(w.delay)await w.delay.promise;
      if(w.fault)return jsonResponse({error:"internal"},500)
    }
    return jsonResponse({items:list.slice(0,200)})
  }
  if(path.endsWith("/messages")){w.gets.push(path);return w.gone?jsonResponse({error:"internal"},500):jsonResponse({items:[]})}
  if(path==="/v1/discovery")return jsonResponse({items:[{...card,bio:w.searchBio??"Old words",unknownText:"hidden"}],nextCursor:null});
  if(path==="/v1/profiles/"+FRIEND){w.gets.push(path);return jsonResponse({...card,...(w.liveBio?{bio:w.liveBio}:{})})}
  if(path==="/v1/friend-requests"&&post){w.posts.push(post);return jsonResponse({...req,...post,from:ME,to:FRIEND},201)}
  throw Error(path);
 };
 const api=new ApiClient({baseUrl:base,getToken:()=>TOKEN,fetchImpl});
 app=mount(React.createElement(SignedInApp,{api,session:sessionOf("A",ME),wsOrigin:"wss://api.example.test",onSignOut:jest.fn()}));
 await app.pass();expect(app.problems).toEqual([]);return w
}
async function accept(opts={}){const w=await start(opts);await tap("Requests");await tap("Accept");expect(w.accepted).toBe(true);return w}
async function edit(opts={}){const w=await start(opts);await tap("Settings");await tap("Edit your profile");return w}
async function visit(opts={}){const w=await start(opts);await tap("Find friends");await tap("Music");await tap("Browse");await tap("quiet_owlYou both like music and speak EnglishEnglishMusicIn their own words"+(w.searchBio??"Old words"));expect(w.gets).toHaveLength(1);return w}
it("control, normal acceptance",async()=>{const w=await accept();expect(w.gets).toHaveLength(1);expect(app.text()).toContain("quiet_owl asked: "+INTRO_PROMPTS.ask_tea.text);expect(app.text()).not.toContain("hidden")});
it("leaving and coming back during the POST must also cancel landing",async()=>{
 const w=await accept({hold:waitFor()});expect(w.reads).toBe(0);await tap("Settings");await tap("Requests");expect(app.text()).toContain("No requests waiting.");w.hold.go();await app.pass();
 expect(app.text()).not.toContain("quiet_owl asked:")
});
it("control, leaving and coming back during GET",async()=>{
 const w=await accept({delay:waitFor()});await tap("Settings");await tap("Requests");w.delay.go();await app.pass();expect(app.text()).not.toContain("quiet_owl asked:")
});
it("one successful read containing the new friendship suffices",async()=>{
 const w=await accept({fault:true});expect(w.reads).toBe(2);const landing=app.text();await tap("Friends");expect(app.text()).toContain("quiet_owl");expect(landing).toContain("quiet_owl asked:")
});
it("the 201st accepted friend gets the question too",async()=>{
 const listed=Array.from({length:200},(_,i)=>({friend:"acct_"+String(i).padStart(22,"Z"),id:"fshp_"+String(i).padStart(22,"Z"),friendHandle:"fox_"+i,since:"2026-12-01T00:00:00.000Z"}));
 listed.forEach(x=>Friendship.parse(x));
 const w=await accept({listed});expect(w.reads).toBe(2);expect(app.problems).toEqual([]);expect(app.text()).toContain("quiet_owl asked:")
});
it("a profile read that removes the bio supersedes the search result",async()=>{
 await visit({liveBio:null});expect(app.text()).toContain("Ask a question");expect(app.text()).not.toContain("Old words")
});
it("block clears the visible bio on return to search",async()=>{
 const w=await visit();await tap("Block");expect(w.posts).toEqual([{accountId:FRIEND}]);expect(app.text()).toContain("Browse");expect(app.text()).not.toContain("Old words")
});
it("late list cannot reopen a friendship already gone on foreground refresh",async()=>{
 const w=await accept({delay:waitFor()});expect(w.reads).toBe(2);w.gone=true;await w.returned();expect(w.reads).toBe(3);expect(w.gets).toHaveLength(0);
 w.delay.go();await app.pass();expect(app.text()).not.toContain("quiet_owl asked:")
});
it("successful foreground resync removes staff-cleared bio",async()=>{
 const w=await visit();w.liveBio=null;await w.returned();await app.pass(7100);expect(w.gets).toHaveLength(2);expect(app.text()).not.toContain("Old words")
});
for(const [v,schema,parse] of [[1,ServerEvent,parseServerFrame],[2,ServerEventV2,parseServerFrameV2]])for(const type of ["friend.request.received","friend.request.updated"]){
 it("future prompt on a real v"+v+" "+type+" envelope",()=>{
   const valid=schema.parse({v,eventId:"evt_AAAAAAAAAAAAAAAAAAAAAA",type,request:makeRequest({status:type.endsWith("updated")?"accepted":"pending",introPromptId:"ask_tea"})});
   expect(parse(JSON.stringify(valid))).toEqual({kind:"event",event:valid});
   const future={...valid,request:{...valid.request,introPromptId:"ask_future"}};
   expect(parse(JSON.stringify({...future,eventId:"bad"})).kind).toBe("ignored");
   expect(parse(JSON.stringify(future))).toEqual({kind:"event",event:future})
 });
}
it("the last input and a chip in one React batch both stick",async()=>{
 const w=await edit();field().onChangeText("Final word");click("Urdu");await app.pass();await tap("Save profile");expect(w.puts).toEqual([{languages:["en","ur"],interests:["music"],bio:"Final word"}])
});
it("future prompt notification reaches the mounted Requests screen",async()=>{
 let socket;
 globalThis.WebSocket=class {protocol="yaarian.v1";constructor(){socket=this}close(){}};
 await start();socket.onopen();await app.pass();await tap("Requests");
 const send=async(letter,id)=>{
  const frame={v:1,eventId:"evt_"+letter.repeat(22),type:"friend.request.received",request:makeRequest({id:"freq_"+letter.repeat(22),from:"acct_"+letter.repeat(22),introPromptId:id})};
  socket.onmessage({data:JSON.stringify(frame)});await app.pass()
 };
 await send("G","ask_word");expect(app.text()).toContain(INTRO_PROMPTS.ask_word.text);
 await send("H","ask_future");expect(app.text()).toContain("Would like to connect")
});
it("legacy line breaks and direction controls, and 160 emoji, remain plain text",async()=>{
 for(const text of ["\u202eقلم\u202c\nnew line","A".repeat(160),"😀".repeat(160)]){
  await visit({searchBio:text,liveBio:text});
  const line=app.find("text",x=>typeof x.type==="string"&&x.words===text&&/Text$/.test(x.type));
  expect(line.props.onPress).toBeUndefined();expect(line.props.numberOfLines).toBeUndefined();
  expect(app.text()).not.toContain("hidden");expect(app.problems).toEqual([]);
  app.unmount();app=undefined;jest.restoreAllMocks()
 }
});
it("the last input and Save in one React batch both stick",async()=>{
 const w=await edit();field().onChangeText("Final word");click("Save profile");await app.pass();expect(app.text()).not.toContain("Save profile");expect(w.puts[0].bio).toBe("Final word")
});
it("typing and tapping a tab in one React batch asks",async()=>{
 await edit();field().onChangeText("Final word");click("Friends");await app.pass();expect(app.text()).toContain("Keep editing")
});
it("control, separated edits, retry and missing vs null",async()=>{
 const w=await edit({fail:true});field().onChangeText("New\n word");await app.pass();await tap("Urdu");await tap("Save profile");expect(field().value).toBe("New\n word");w.fail=false;await tap("Save profile");expect(w.puts[1].bio).toBe("New word");
 await tap("Edit your profile");await tap("Music");await tap("Save profile");expect(w.puts[2]).not.toHaveProperty("bio");
 await tap("Edit your profile");field().onChangeText("");await app.pass();await tap("Save profile");expect(w.puts[3].bio).toBeNull()
});
it("different speaker from a friend named You",()=>{
 const f={...fresh,friendHandle:DisplayHandle.parse("You")};expect(openerLine(f,ME)).not.toBe(openerLine({...f,opener:{...opener,askedBy:ME}},ME))
});
it("ten previews and sends match, only one request per double click",async()=>{
 const w=await visit();for(const [id,q] of Object.entries(INTRO_PROMPTS))if(q.kind==="question"){
   await tap("Ask a question");await tap(q.text);expect(app.text()).toContain("You will send:"+q.text+"Send this question");
   click("Send this question");click("Send this question");await app.pass();expect(w.posts.at(-1)).toEqual({to:FRIEND,introPromptId:id})
 } expect(w.posts).toHaveLength(10);expect(app.problems).toEqual([])
});
it("draft and profile update agree",()=>{
 for(const s of ["\u202ehello\r\nاردو","\u2066hi\u2069","\u0000","x".repeat(161),"😀".repeat(160),"\u200b","\ud800","a".repeat(320),"e\u0301".repeat(160),"🌾".repeat(159)+"a",""]){
 const draft=buildProfileUpdate({...catalog,bio:s},catalog);expect(draft!==null).toBe(validateBioDraft(s).ok);
 if(draft)expect(ProfileUpdate.parse(draft).bio).toBe(tidyBio(s)||null)
 }
});
