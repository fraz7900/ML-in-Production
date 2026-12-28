import { faults } from "./faults.mjs";
const here = new URL(".",import.meta.url).pathname;
const root = new URL("../../projects/yaarian/services/backend",import.meta.url).pathname;
const fault=process.env.FAULT, probe=process.env.PROBE;
if(fault&&!faults[fault])throw Error(fault);
export default {root,cacheDir:here+"cache",server:{fs:{strict:false}},
resolve:{alias:[{find:/^@src\//,replacement:root+"/src/"}]},
plugins:[{name:"review",enforce:"pre",
resolveId(s,i){if(i?.startsWith(here)&& !/^([./]|@src|node:)/.test(s))return this.resolve(s,root+"/src/app.ts",{skipSelf:true})},
transform(code,id){
for(const [file,a,b] of faults[fault]??[]){
if(id!==root+"/src/"+file)continue;
if(code.split(a).length!==2)throw Error("bad plant "+fault+" "+a);
code=code.replace(a,()=>b);
console.error("LOADED",fault,file,a)
}
return {code,map:null}
}}],test:{testTimeout:30000,hookTimeout:30000,...(probe?{dir:here,include:[here+probe+".test.ts"]}:{})}}
