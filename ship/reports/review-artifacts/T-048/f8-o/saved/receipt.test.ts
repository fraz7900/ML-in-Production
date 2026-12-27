// F-T-048-780. Same sign-in and same outbox throughout. Only HTTP and the device are simulated.
import { begin, end, phoneApp, deferred, ears, REPORT, THANKS, press, action, live, field, jsonResponse, React } from "./remount";
import { safetyOutboxFor } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import * as kit from "../../projects/yaarian/apps/mobile/src/ui/kit";
afterEach(end);
for (const os of ["ios","android"] as const)
for (const route of ["rebuild", "403"] as const)
for (const how of ["500","timeout"] as const)
test(os+" "+route+" "+how+" first receipt waits beside a second form, same sign-in", async()=>{
  begin(os);
  const e=ears(), start=e.times(THANKS);
  const real=kit.Notice;
  let fills=0;
  jest.spyOn(kit,"Notice").mockImplementation(function Observe(props){
    const prev=React.useRef<string|null|undefined>(undefined);
    React.useLayoutEffect(()=>{
      if(props.live && props.text===THANKS && prev.current===null) fills++;
      prev.current=props.text;
    });
    return React.createElement(real,props);
  });
  const said=()=>os==="ios"?e.times(THANKS)-start:fills;
  const q=await phoneApp(), scope=q.owner.scopes.current()!, box=safetyOutboxFor(scope)!;
  let app=q.app;
  const events:boolean[]=[];
  box.onSent((r,u)=>{if(r.kind==="report")events.push(u)});
  const a=deferred<Response>(), b=deferred<Response>();
  try {
    await q.chat();
    q.answers.set(REPORT,()=>a.promise);
    await press(app,"Report message",0);
    field(app).onChangeText!("words");await app.pass();
    await press(app,"Harassment");await press(app,"Send report");await press(app,"Back");
    await app.pass(31000);
    q.answers.set(REPORT,()=>b.promise);
    await press(app,"Try again");
    expect(q.sent.filter(k=>k===REPORT)).toHaveLength(2);
    await press(app,"Report message",1);
    expect(app.text()).toContain("hello m2");
    a.resolve(new Response(null,{status:204}));await app.pass();
    expect(events).toEqual([true]);
    expect(box.hasOpenForm()).toBe(true);
    expect(box.getReportOnWay()).toBe(true);
    expect(said()).toBe(0);
    if(route==="rebuild"){
      app.unmount();
      app=q.rebuild();await app.pass();
    }else{
      const key="GET /v1/friendships", was=q.answers.get(key)!;
      const status=deferred<Response>();
      q.answers.set("GET /v1/account/status",()=>status.promise);
      q.answers.set(key,()=>jsonResponse({error:"suspended"},403));
      await scope.api.listFriends().catch(()=>{});await app.pass();
      expect(q.owner.auth.getView().barred).not.toBeNull();
      q.answers.set(key,was);
      status.resolve(jsonResponse({status:"active"}));await app.pass();
      expect(q.owner.auth.getView().barred).toBeNull();
    }
    expect(action(app,"Find friends")).toBeDefined();
    expect(q.owner.scopes.current()).toBe(scope);
    expect(safetyOutboxFor(scope)).toBe(box);
    expect(box.hasOpenForm()).toBe(false);
    const before=said();
    if(how==="timeout")await app.pass(31000);
    else b.resolve(jsonResponse({error:"internal"},500));
    await app.pass(1000);
    expect(box.getReportOnWay()).toBe(false);
    expect(box.getSnapshot()).toHaveLength(0);
    expect(events).toHaveLength(2);
    const visible=live(app).includes(THANKS);
    console.log(os,route,how,{events,before,after:said(),visible});
    expect({said:said(),visible}).toEqual({said:1,visible:true});
  } finally {app.unmount()}
});
