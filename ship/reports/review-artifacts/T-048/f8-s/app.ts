import { makeCall } from "../test-support/fixtures";
function input(app: Mounted) {
  return app.find("report words", ({type,props}) => typeof type === "string" && typeof props.onChangeText === "function" && props.accessibilityLabel === "What happened? (optional)").props;
}
for(const os of ["ios","android"] as const) {
  for (const order of ["before Close", "after Close", "retry with Close", "retry control"] as const) {
    test("same message retyped "+order+" "+os, async()=>{
      const words = "The first report.";
      const {app, outbox, posts, said} = await openReport(os,words);
      await press(app,"Send report");
      expect(posts).toHaveLength(1);
      await app.pass(timeout);
      await press(app,"Back");
      expect(outbox.getSnapshot()[0]?.requests).toHaveLength(1);
      if(order.startsWith("retry")) await press(app,"Try again");
      expect(posts).toHaveLength(order.startsWith("retry")?2:1);
      if(order==="after Close" || order==="retry with Close") await press(app,"Close");
      await press(app,"Report message");
      await press(app,"Harassment");
      input(app).onChangeText!("revising");
      await app.pass();
      input(app).onChangeText!(words);
      await app.pass();
      expect(input(app).value).toBe(words);
      if(order==="before Close") await press(app,"Close");
      if(order!=="retry control") expect(outbox.getSnapshot()).toEqual([]);
      posts.at(-1)!.resolve(ok());
      await app.pass(100);
      expect(outbox.getSnapshot()).toEqual([]);
      const state = {field:input(app).value, fallback:outbox.draft(FRIEND)};
      await press(app,"Back");
      expect(said()).toBe(1);
      await press(app,"Report message");
      const reopened = input(app).value;
      const count = posts.length;
      if(reopened===words) {
        await press(app,"Harassment");
        await press(app,"Send report");
      }
      expect({...state, reopened, extraPosts:posts.length-count}).toEqual({field:"",fallback:"",reopened:"",extraPosts:0});
    });
  }
  for(const words of ["", "call details"]) for(const path of ["dismiss","suspend","present"]) {
    test("call 817 "+os+" "+path+" "+words, async()=>{
      const q = await openReport(os,"");
      const {scope,app,posts,outbox,said} = q;
      await press(app,"Back");
      const now = Date.now();
      const call = makeCall({caller:FRIEND,callee:ME,createdAt:new Date(now).toISOString(),ringExpiresAt:new Date(now+60000).toISOString()});
      const eventId = "evt_HHHHHHHHHHHHHHHHHHHHHH";
      scope.bus.publish({v:1,eventId,type:"call.ringing",call} as never);
      await app.pass(1000);
      await press(app,"Report");
      await press(app,"Harassment");
      if(words) { input(app).onChangeText!(words); await app.pass(); }
      await press(app,"Send report");
      expect(posts).toHaveLength(1);
      if(path==="dismiss"){
        scope.bus.publish({v:1,eventId,type:"call.cancelled",callId:call.id} as never);
        await app.pass(1000);
        await press(app,"Close");
        expect(action(app,"Sending…")).toBeUndefined();
      }
      if(path==="suspend") await q.suspend();
      expect(outbox.getReportOnWay()).toBe(true);
      posts[0]!.resolve(ok());
      await app.pass(200);
      if(path==="suspend") await q.lift();
      await app.pass(2000);
      expect([said(),visibleThanks(app),outbox.getReportOnWay()]).toEqual([1,1,false]);
    });
  }
}
