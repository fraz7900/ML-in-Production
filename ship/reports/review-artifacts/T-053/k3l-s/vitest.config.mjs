import extra from './new.mjs'
import old from './plants.mjs'
const faults={...old,...extra}; const here=new URL(".",import.meta.url).pathname
const root=new URL("../../projects/yaarian/services/backend",import.meta.url).pathname
const name=process.env.MUTANT
const plant={name:"review",enforce:"pre",
 resolveId(s,i){if(i?.startsWith(here)&&!s.match(/^(\.|\/|@src\/|node:)/))return this.resolve(s,root+"/src/app.ts",{skipSelf:true})},
 transform(c,id){
 if(!name)return
 if(name==="oldWrongKind"&&id.endsWith("/k3k-repro.test.ts"))return c.replace("since. No code was made. Look","since. Nothing was done. Look")
 if(name==="oldWrongKind"&&id.endsWith("/menu.ts"))c=c.replace("since. No code was made. Look","since. Nothing was done. Look")
 if(name.startsWith("main-")){
 if(id.endsWith("/k3k-terminal.test.ts"))return c.replaceAll("node --import tsx src/staff/main.ts","node --import "+here+"child.mjs?name="+name+" --import tsx src/staff/main.ts")
 return
 }
 const [file,from,to,,n=0]=faults[name]
 if(id!==new URL("file://"+root+"/src/staff/"+file+".ts").pathname)return
 const a=c.split(from)
 if(a.length<n+2)throw Error("missing "+name)
 return 'import {appendFileSync as markLoaded} from "node:fs"; markLoaded('+JSON.stringify(here+"marks.txt")+',"LOADED '+name+'\\n");console.error("LOADED '+name+'");\n'+a.slice(0,n+1).join(from)+to+a.slice(n+1).join(from)
 }}
export default {root,cacheDir:here+'cache',plugins:[plant],resolve:{alias:[{find:/^@src\//,replacement:root+"/src/"}]},server:{fs:{strict:false}},
test:{fsModuleCache:false,fileParallelism:false,maxWorkers:1,testTimeout:120000,hookTimeout:60000,...(process.env.PROBE?{dir:here,include:process.env.PROBE.split(",").map(n=>here+n+".probe.test.ts")}:{})}}
