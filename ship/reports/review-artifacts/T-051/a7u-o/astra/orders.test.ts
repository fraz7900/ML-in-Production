import {LoaderStore} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/hooks/loaderStore";
test("two and three reads, new epoch, success/failure, explicit/silent, all settlement orders",async()=>{
 let checked=0, hidden=0;
 for(const n of [2,3])for(const order of n===2?[[0,1],[1,0]]:[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]])
 for(let mask=0;mask<(1<<(2*n));mask++)for(let epoch=0;epoch<n;epoch++)for(const pre of [false,true]){
 const a:any[]=[]; const store=new LoaderStore<number>(()=>new Promise((ok,no)=>a.push({ok,no})));
 if(pre)store.set(-1);
 for(let i=0;i<n;i++){if(i===epoch&&i>0)store.dispose();store.reload({silent:!!(mask&(1<<(n+i)))})}
 let failed=-1;let last=-1;let pending=n-epoch;let asked=false;
 for(const i of order){
 const success=!!(mask&(1<<i));if(success)a[i].ok(i);else a[i].no(new Error("offline"));await Promise.resolve();
 if(i>=epoch){pending--;if(success)last=Math.max(last,i);if(!success)failed=Math.max(failed,i);asked=asked||!(mask&(1<<(n+i)))}
 const s=store.getSnapshot();
 expect(s.loading).toBe(pending>0);
 expect(s.data).toBe(last>=0?last:pre?-1:null);
 if(last>failed)expect(s.error).toBeNull();
 }
 if(last<0 && (!pre||asked)&&!store.getSnapshot().error)hidden++;
 checked++;
 }
 console.log({checked,hidden});
 expect(hidden).toBe(0);
});
