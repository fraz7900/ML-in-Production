import { mount, startApp, press, buttons, at, event, lines, flat, off } from "./hands";
import * as React from "react";
import { TextInput, useColorScheme } from "react-native";
import { INTRO_PROMPTS } from "@yaarian/shared";
import { FriendsScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/screens/FriendsScreen";
import { DiscoveryScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/screens/DiscoveryScreen";
import { ProfileScreen } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/screens/ProfileScreen";
import { colours } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/ui/theme";
import { faults } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/lookWalk";
import { writeFileSync } from "fs";
import { book, shot } from "./shot";
import { readFileSync } from "fs";
const el=React.createElement, noop=()=>{};
const cards=["quiet_owl","calm_fox"].map((handle,i)=>({handle,accountId:"acct_"+(i?"B":"A").repeat(24),interests:["music"],languages:["en"]}));
const own={...cards[0],accountId:"acct_"+"M".repeat(24),handle:"mine"};
const touch={...event,currentTarget:{measure:noop},nativeEvent:{touches:[{pageX:2,pageY:2}],changedTouches:[{pageX:2,pageY:2}]}};
const down=(b)=>{expect(b.props.onStartShouldSetResponder()).toBe(true);b.props.onResponderGrant(touch);return ()=>b.props.onResponderRelease(touch)};
let app;
beforeEach(()=>{jest.useFakeTimers();useColorScheme.mockReturnValue("light")});
afterEach(()=>{app?.unmount();expect(app?.problems??[]).toEqual([]);app=undefined;jest.useRealTimers()});
it.each(["friends","search"])("held tile follows identity through reordered %s",async kind=>{
 let change,opened,items=cards;
 const api={discover:async()=>({items,nextCursor:null}),getProfile:async id=>{opened=id;return cards[0]}};
 function Host(){
 const [epoch,set]=React.useState(0);change=()=>set(1);
 return kind==="friends"?el(FriendsScreen,{friends:{error:null,data:{items:items.map(c=>({id:"fr"+c.accountId,friend:c.accountId,friendHandle:c.handle}))}},onOpen:f=>opened=f.friend}):el(DiscoveryScreen,{api,own,catalog:own,resyncs:epoch})}
 app=mount(el(Host)); await app.pass();
 if(kind==="search"){await press(app,"Music");await press(app,"Browse")}
 const tiles=()=>buttons(app).filter(b=>/^(quiet_owl|calm_fox)/.test(b.words));
 const held=tiles()[0];expect(held.words).toMatch(/^quiet_owl/);
 expect(held.props).toMatchObject({accessible:true,accessibilityRole:"button"});
 expect(flat(held.props.style)).toMatchObject({padding:16,backgroundColor:colours.light.tile});
 const up=down(held);
 items=[...cards].reverse();change();await app.pass();
 expect(tiles()[0].words).toMatch(/^calm_fox/);
 expect(tiles()[1].props.onResponderRelease).toBe(held.props.onResponderRelease);
 up();await app.pass();expect(opened).toBe(cards[0].accountId);
});
const hi="Send friend request",ask="Ask a question",send="Send this question",choose="Choose other words",other="We both speak English!";
const sent=[];
async function profile(){
 sent.length=0;let change;
 function Host(){const [self,set]=React.useState(own);change=set;
 return el(ProfileScreen,{api:{getProfile:async()=>cards[0],sendFriendRequest:async x=>sent.push(x)},own:self,profile:cards[0],onBack:noop})}
 app=mount(el(Host));await app.pass();return change;
}
it("fallback while send held",async()=>{
 const change=await profile();await press(app,choose);await press(app,other);
 const preview=()=>lines(app)[lines(app).indexOf("You will send:")+1];
 expect(preview()).toBe(other);const up=down(at(app,hi));change({...own,languages:["ur"]});await app.pass();
 expect(preview()).toBe(INTRO_PROMPTS.hi_connect.text);up();await app.pass();
 expect(sent.map(x=>x.introPromptId)).toEqual([]);
});
it("question disclosure keeps its focus target",async()=>{
 await profile();const old=at(app,ask);expect(old.props.accessibilityState.expanded).toBe(false);
 await press(app,ask);const now=at(app,ask);expect(now.props.accessibilityState.expanded).toBe(true);
 expect(old.props.onResponderRelease===now.props.onResponderRelease).toBe(true);
});
it("one filled action with a question and report open",async()=>{
 await profile();await press(app,ask);await press(app,INTRO_PROMPTS.ask_song.text);
 await press(app,"Report");await press(app,"Spam or scam");
 const actions=buttons(app).filter(b=>!off(b)&&flat(b.props.style).backgroundColor===colours.light.action);
 expect(actions.map(x=>x.words)).toHaveLength(1);
});
it("cover and dismissal, Back and tabs with open choices",async()=>{
 app=startApp();await app.pass();await app.online();
 await press(app,"Find friends");await press(app,"Music");await press(app,"Browse");
 const open=()=>press(app,buttons(app).find(b=>b.words.startsWith("quiet_owl")).words);
 await open();await press(app,choose);await press(app,other);
 app.server.refusal="client_too_old";await app.pass(3000);await app.away();await app.pass(2200);
 expect(buttons(app).map(b=>b.words)).toContain("Not now");
 expect(app.text()).not.toMatch(/quiet_owl|Choose other words|Requests|Send friend request/);
 await press(app,"Not now");expect(at(app,choose).props.accessibilityState.expanded).toBe(true);
 expect(at(app,other).props.accessibilityState.selected).toBe(true);
 app.server.refusal=null;await press(app,"Back");await open();
 expect(at(app,choose).props.accessibilityState.expanded).toBe(false);
 await press(app,ask);await press(app,INTRO_PROMPTS.ask_song.text);await press(app,"Requests");
 expect(at(app,"Requests").props.accessibilityState.selected).toBe(true);
 await press(app,"Find friends");expect(app.text()).not.toContain(send);
 expect(app.server.asked.filter(s=>s==="POST /v1/friend-requests")).toEqual([]);
});
it("the walk rejects an invisible typed draft",()=>{
 const c=colours.dark;
 expect(faults([{type:TextInput,props:{style:{color:c.field,backgroundColor:c.field},value:"my draft"},words:"",depth:1}],"dark")).toHaveLength(1);
});
it("draw changes at 320",async()=>{
 app=startApp();await app.pass();await app.online();const pages=[];
 const keep=name=>{for(const scale of [1,2])for(const width of [320,360,390])pages.push({name:name+"-"+width+"-"+scale,width,html:shot(app.drawn(true),scale),page:colours.light.page,text:colours.light.text})};
 await press(app,"Requests");keep("requests");
 await press(app,"Find friends");await press(app,"Music");await press(app,"Browse");await press(app,buttons(app).find(b=>b.words.startsWith("quiet_owl")).words);
 keep("hello");await press(app,ask);keep("ask");await press(app,INTRO_PROMPTS.ask_song.text);keep("picked");await press(app,ask);keep("closed");
 writeFileSync(__dirname+"/pages/steps.html",book(pages).replace("const r=p.getBoundingClientRect(), name=p.dataset.name;",`
 const r=p.getBoundingClientRect(), name=p.dataset.name;
 for(const e of p.querySelectorAll("[data-tap]")){
   if(!["Send friend request","Send this question","Ask a question","Requests","Report","Block"].includes(e.dataset.tap)) continue;
   const b=e.getBoundingClientRect();out.push([name,e.dataset.tap,b.left-r.left,b.top-r.top,b.right-r.left,b.bottom-r.top].join(" "));
 }
 `));
});
it("second tap at the measured center of the empty question toggle",async()=>{
 app=startApp();await app.pass();await app.online();
 for(const label of ["Find friends","Music","Browse"])await press(app,label);
 await press(app,buttons(app).find(b=>b.words.startsWith("quiet_owl")).words);
 await press(app,ask);await app.pass(1000);
 expect(off(at(app,send))).toBe(true);
 const rows=readFileSync(__dirname+"/../steps.log","utf8").split("\n");
 const rect=(prefix:string)=>rows.find(r=>r.startsWith(prefix+" "))!.split(" ").slice(-4).map(Number);
 const [x0,y0,x1,y1]=rect("ask-360-1 "+ask);
 const x=(x0+x1)/2,y=(y0+y1)/2;
 down(at(app,ask))();await app.pass(100);
 const [l,t,r,b]=rect("hello-360-1 "+hi);
 expect(x>=l&&x<=r&&y>=t&&y<=b).toBe(true);
 down(at(app,hi))();await app.pass();
 expect(app.server.asked.filter(s=>s==="POST /v1/friend-requests")).toEqual([]);
});
it("35 hellos and 10 questions match their exact payloads and their displayed substitutions",async()=>{
 const change=await profile();
 const langs={en:"English",hi:"Hindi",ur:"Urdu",es:"Spanish",pa:"Punjabi"};
 const interests=["cricket","urdu-poetry","chess","cycling","cooking","gardening","music","reading"];
 change({...own,languages:Object.keys(langs),interests});await app.pass();
 await press(app,choose);
 let count=0;
 for(const [id,p] of Object.entries(INTRO_PROMPTS)){
  if(id==="voice_later")continue;
  const question=p.kind==="question";
  const values=p.placeholder==="language"?Object.keys(langs):p.placeholder==="interest"?interests:[null];
  for(const v of values){
   const label=p.text.replace("{language}",langs[v]).replace("{interest}",v==="urdu-poetry"?"Urdu poetry":v);
   if(question)await press(app,ask);
   await press(app,label);
   const all=lines(app);expect(all[all.indexOf("You will send:")+1]).toBe(label);
   const button=at(app,question?send:hi);expect(off(button)).toBe(false);down(button)();await app.pass();
   expect(sent[count++]).toEqual({to:cards[0].accountId,introPromptId:id,...(v===null?{}:p.placeholder==="language"?{introLanguage:v}:{introInterest:v})});
  }
 }
 expect(sent).toHaveLength(45);
});
