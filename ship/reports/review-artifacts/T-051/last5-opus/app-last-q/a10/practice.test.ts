import React from "react";
import {fakes,unfake,pass,turn} from "./app";
import {FakeClock} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import {mount} from "./mount";
import {PracticeCard} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/PracticeCard";
import {req} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/askHarness";
import {FRIEND,ME} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
jest.mock("react-native-safe-area-context",()=>({SafeAreaView:"SafeAreaView"}));
beforeEach(()=>fakes());afterEach(()=>unfake());
test("one continuous touch on Yes leaves and returns",async()=>{
 const card=req({requester:FRIEND,recipient:ME});
 const snapshot={card,name:"calm_fox",more:0,inCall:false,answering:null,connecting:false,text:null};
 const door={yes:jest.fn(),notNow:jest.fn(),microphone:async()=>true,snapshot:()=>snapshot,subscribe:()=>()=>undefined};
 const clock=new FakeClock();
 const s=mount(React.createElement(PracticeCard,{door,onReport:jest.fn(),setTimer:clock.setTimer}));
 try{
 await turn();expect(s.errors).toEqual([]);
 const p=s.button("Yes, start the call").props;
 const target={measure(done){done(0,0,100,100,10,10)}};
 const event=(x)=>({persist(){},currentTarget:target,nativeEvent:{pageX:x,pageY:50}});
 p.onResponderGrant(event(40));clock.advance(170);
 await pass(170);p.onResponderMove(event(200));
 clock.advance(920);await pass(920);p.onResponderMove(event(40));p.onResponderRelease(event(40));await turn();
 expect(door.yes).not.toHaveBeenCalled();
 }finally{s.render(null)}
});
