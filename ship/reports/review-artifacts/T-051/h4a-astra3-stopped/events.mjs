// Preload AFTER timing.mjs, or by itself for a slow event response.
import cp from "node:child_process";
import {syncBuiltinESMExports} from "node:module";
const spawn=cp.spawn;
const slow = process.argv.at(-1)==="slow";
let first=true;
cp.spawn=(bin,args,opts)=>{
  if(bin==="docker" && args[0]==="events" && first) {
    first=false;
    if(!slow) {
      // Force a real Docker CLI diagnostic in place of the first event lookup.
      const child=spawn(bin,[...args,"--invalid-review-flag"],opts);
      let out=0,err=0;
      child.stdout.on("data",c=>{out+=c.length});
      child.stderr.on("data",c=>{err+=c.length});
      child.on("close",code=>console.log("PROBE events", {code,out,err}));
      return child;
    }
    const child=spawn(bin,args,opts);
    const emit=child.emit;
    child.emit=function(event,...values) {
      if(event!=="close") return emit.call(this,event,...values);
      console.log("PROBE events delivery delayed 13 seconds");
      setTimeout(()=>emit.call(this,event,...values),13000);
      return true;
    };
    return child;
  }
  return spawn(bin,args,opts);
};
syncBuiltinESMExports();
