import {mount} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/realApp/mount";
import * as React from "react";
import {AppState} from "react-native";
import {ServerEvent,ServerEventV2} from "@yaarian/shared";
import {SignedInApp} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/SignedInApp";
import {ApiClient} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/api/client";
import {ME, FRIEND, FRIENDSHIP, TOKEN, makeRequest, jsonResponse} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
import {sessionOf} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/storageFakes";
import {INTRO_PROMPTS, ProfileUpdate, Friendship, DisplayHandle, tidyBio} from "@yaarian/shared";
import {openerLine} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/viewmodel/chat";
import {parseServerFrame,parseServerFrameV2} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/events/serverEvents";
import {validateBioDraft,buildProfileUpdate} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/viewmodel/profileSetup";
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
  const req=makeRequest({introPromptId:w.hello?"hi_connect":"ask_tea",status:w.accepted?"accepted":"pending"});
  if(path==="/v1/catalog")return jsonResponse(catalog);
  if(path==="/v1/blocks"){w.posts.push(post);return new Response(null,{status:204})}
  if(path==="/v1/me/profile"){
    if(post){w.puts.push(post);if(w.fail)return jsonResponse({error:"internal"},500);if("bio" in post)w.bio=post.bio}
    return jsonResponse({...card,accountId:ME,handle:"test_me",...(w.bio?{bio:w.bio}:{}),novel:"hidden"})
  }
  if(path==="/v1/friend-requests"&&!post)return jsonResponse({items:[req]});
  if(path.endsWith("/actions")){
    if(w.lost){if(w.accepted)return jsonResponse({error:"conflict"},409);w.accepted=true;throw new Error("lost")};w.accepted=true;if(w.hold)await w.hold.promise;
    return jsonResponse({...req,status:"accepted",friendship:fresh})
  }
  if(path==="/v1/friendships"){
    const list=w.accepted&&!w.gone?[...w.listed,{...fresh,opener:{...opener,novel:"hidden"}}]:w.listed;
    if(w.accepted&&++w.reads===1){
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
 function Host(){const [cover,set]=React.useState(null);w.set=set;return React.createElement(SignedInApp,{api,cover,session:sessionOf("A",ME),wsOrigin:"wss://api.example.test",onSignOut:jest.fn()})}app=mount(React.createElement(Host));
 await app.pass();expect(app.problems).toEqual([]);return w
}
async function accept(opts={}){const w=await start(opts);await tap("Requests");await tap("Accept");expect(w.accepted).toBe(true);return w}
async function edit(opts={}){const w=await start(opts);await tap("Settings");await tap("Edit your profile");return w}
async function visit(opts={}){const w=await start(opts);await tap("Find friends");await tap("Music");await tap("Browse");await tap("quiet_owlYou both like music and speak EnglishEnglishMusicIn their own words"+(w.searchBio??"Old words"));expect(w.gets).toHaveLength(1);return w}

it("cover stays when answer arrives",async()=>{
 const w=await accept({hold:waitFor()});w.set(React.createElement("Text",null,"COVER"));await app.pass();w.hold.go();await app.pass();w.set(null);await app.pass();expect(app.text()).not.toContain("asked:");
});
it("lost and 409",async()=>{const w=await accept({lost:true});await tap("Accept");expect(app.text()).not.toContain("asked:")});
it("failed post read then successful silent disappearance",async()=>{
 const w=await accept({fault:true});expect(app.text()).toContain("asked:");w.gone=true;await w.returned();expect(app.text()).toContain("no longer");
});
