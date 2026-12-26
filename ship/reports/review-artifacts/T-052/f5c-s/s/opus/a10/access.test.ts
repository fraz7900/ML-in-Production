import {app,fakes,unfake,press,pass,DEL} from "./app";
beforeEach(()=>fakes());afterEach(()=>unfake());
test.each([0,-60000])("cancelled touch before accessibility click with wall adjustment %i",async(delta)=>{
 const a=await app(),s=await a.start();
 try{
 await press(s,"Settings");
 const original=Date.now;let offset=0;
 jest.spyOn(Date,"now").mockImplementation(()=>original()+offset);
 const start=performance.now();await press(s,"Delete my account");
 const p=s.button("Delete for good").props;
 const e={persist(){},currentTarget:{measure(done){done(0,0,100,100,10,10)}},nativeEvent:{pageX:40,pageY:50}};
 p.onResponderGrant(e);expect(performance.now()-start).toBeLessThan(500);
 offset=delta;p.onResponderTerminate(e);await pass(650);
 await press(s,"Delete for good");
 expect(a.count(DEL)).toBe(1);
 }finally{s.render(null)}
});
