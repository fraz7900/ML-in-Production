
test.each(["active","suspended","offline"])("bursts and two retries %s",async answer=>{
 const waiting=[];
 const status=jest.fn(()=>new Promise((ok,no)=>waiting.push({ok,no})));
 const {a,auth,timers}=await setup(status);
 const mark=auth.currentAsked();auth.connectionAccepted();
 const refuse=()=>auth.suspended(a.sessionToken,mark);
 for(let i=0;i<10;i++)refuse();
 expect(waiting).toHaveLength(1);
 waiting[0].ok({status:"active"});await tick();
 expect(waiting).toHaveLength(2);
 if(answer==="offline"){
  for(let i=1;i<=3;i++){
   waiting[i].no(new Error("offline"));await tick();
   if(i<=2){const t=timers.find(t=>!t.off&&t.ms===(i===1?5000:15000));expect(t).toBeDefined();t.off=true;t.run();await tick()}
  }
  expect(waiting).toHaveLength(4);
  expect(timers.filter(t=>!t.off&&[5000,15000].includes(t.ms))).toHaveLength(0);
 }else{
  waiting[1].ok({status:answer,until:null,reason:"spam"});await tick();
  expect(auth.getView().barred!==null).toBe(answer==="suspended");
  expect(waiting).toHaveLength(2)
 }
});
test("new refusal while a doubt check is outstanding needs a fresh question even when the first times out",async()=>{
 let reject;const held=new Promise((_,no)=>reject=no);
 const status=jest.fn().mockReturnValueOnce(held).mockResolvedValue({status:"suspended",until:null,reason:"spam"});
 const {a,auth}=await setup(status);
 const mark=auth.currentAsked();auth.connectionAccepted();
 auth.suspended(a.sessionToken,mark);auth.suspended(a.sessionToken,mark);
 expect(status).toHaveBeenCalledTimes(1);reject(new Error("offline"));await tick();
 expect(status).toHaveBeenCalledTimes(2)
});
