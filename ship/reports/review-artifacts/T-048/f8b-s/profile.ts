import {isKnownFriend} from "../src/viewmodel/askedRequests";
for(const row of [accepted,outgoing]) for(const olderFirst of [true,false]){
 test("Astra newer empty vs older "+row.status+" olderFirst="+olderFirst,async()=>{
   const old=deferred<List>(), fresh=deferred<List>();
   const list=jest.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
   const api=apiFor(list);const a=open(api);await a.app.pass(50); const b=open(api);await b.app.pass(50);
   expect(list).toHaveBeenCalledTimes(2);
   const confirm=async()=>{old.resolve({items:[row]});await a.app.pass(50)};
   const clear=async()=>{fresh.resolve({items:[]});await b.app.pass(50)};
   if(olderFirst){await confirm();await clear()}else{await clear();await confirm()}
   await a.app.pass(50);await b.app.pass(50);
   expect({shared:confirmedAsked(api,FRIEND),friend:isKnownFriend(api,FRIEND),offerB:b.offered(),offerA:a.offered()}).toEqual({shared:false,friend:false,offerB:true,offerA:true});
 });
 test("Astra older empty vs newer "+row.status+" olderFirst="+olderFirst,async()=>{
   const old=deferred<List>(), fresh=deferred<List>();
   const list=jest.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
   const api=apiFor(list);const a=open(api);await a.app.pass(50); const b=open(api);await b.app.pass(50);
   expect(list).toHaveBeenCalledTimes(2);
   const confirm=async()=>{fresh.resolve({items:[row]});await b.app.pass(50)};
   const clear=async()=>{old.resolve({items:[]});await a.app.pass(50)};
   if(olderFirst){await clear();await confirm()}else{await confirm();await clear()}
   await a.app.pass(50);await b.app.pass(50);
   expect([confirmedAsked(api,FRIEND),isKnownFriend(api,FRIEND),a.offered(),b.offered()]).toEqual([true,row===accepted,false,false]);
 });
}
test("Astra conflict confirmation outranks read started during POST completion notice",async()=>{
 const held=deferred<List>(),check=deferred<List>();
 const api=apiFor(jest.fn().mockResolvedValueOnce({items:[]}).mockReturnValueOnce(check.promise).mockReturnValueOnce(held.promise),async()=>{throw new ApiError("conflict",409)});
 const a=open(api);await a.app.pass(50);await a.send();
 const b=open(api);await b.app.pass(50);
 check.resolve({items:[outgoing]});await a.app.pass(50);
 expect(a.app.text()).toContain(sent);
 held.resolve({items:[]});await b.app.pass(50);expect(b.offered()).toBe(true);
});
test("Astra conflict neutral survives acceptance then ending",async()=>{
 let list:List={items:[]};const a=open(apiFor(async()=>list,async()=>{throw new ApiError("conflict",409)}));
 await a.app.pass(50);await a.send();list={items:[accepted]};await a.refresh();list={items:[]};await a.refresh();
 expect(a.offered()).toBe(true);expect(a.app.text()).toContain(neutral);
});
