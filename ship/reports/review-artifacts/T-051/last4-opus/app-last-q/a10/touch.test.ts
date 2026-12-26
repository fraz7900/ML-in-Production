import {app,fakes,unfake,press,turn,pass,DEL} from "./app";
beforeEach(()=>fakes());
afterEach(()=>unfake());
test.each([false,true])("one continuous touch from inside the guard, leave and reenter = %s",async(move)=>{
 const a=await app(),s=await a.start();
 try {
 await press(s,"Settings");const start=performance.now();await press(s,"Delete my account");
 const p=s.button("Delete for good").props;
 const target={measure(done){done(0,0,100,100,10,10)}};
 const event=(x)=>({persist(){},currentTarget:target,nativeEvent:{pageX:x,pageY:50}});
 expect(p.onStartShouldSetResponder()).toBe(true);
 p.onResponderGrant(event(40));
 expect(performance.now()-start).toBeLessThan(500);
 await pass(170);
 if(move)p.onResponderMove(event(200));
 await pass(390);
 if(move)p.onResponderMove(event(40));
 p.onResponderRelease(event(40));await turn();
 expect(s.errors).toEqual([]);
 expect(a.count(DEL)).toBe(0);
 }finally{s.render(null)}
});
