import {execFileSync} from 'node:child_process'
import extra from './new.mjs'
const old={}
const faults={...old,...extra}; const here=new URL(".",import.meta.url).pathname
const root=new URL("../../projects/yaarian/services/backend",import.meta.url).pathname
const name=process.env.MUTANT
const plant={name:"review",enforce:"pre",
 resolveId(s,i){if(i?.startsWith(here)&&!s.match(/^(\.|\/|@src\/|node:)/))return this.resolve(s,root+"/src/app.ts",{skipSelf:true})},
 transform(c,id){
 if(!name)return
 if(name==="base"){
 if(["menu","terminal","main","decisions"].some(f=>id===root+"/src/staff/"+f+".ts")){
 const code=execFileSync("git",["show","27db3829ac580eaf7a052962ecf2da227924b48d:projects/yaarian/services/backend/src/staff/"+id.split("/").at(-1)],{cwd:root,encoding:"utf8"})
 return 'console.error("LOADED base '+id.split("/").at(-1)+'");\n'+code
 }
 return
 }
 const [file,from,to,,n=0]=faults[name]
 if(id!==new URL("file://"+root+"/src/staff/"+file+".ts").pathname)return
 const a=c.split(from)
 if(a.length<n+2)throw Error("missing "+name)
 return 'import {appendFileSync as markLoaded} from "node:fs"; markLoaded('+JSON.stringify(here+"marks.txt")+',"LOADED '+name+'\\n");console.error("LOADED '+name+'");\n'+a.slice(0,n+1).join(from)+to+a.slice(n+1).join(from)
 }}
export default {root,cacheDir:here+'cache',plugins:[plant],resolve:{alias:[{find:/^@src\//,replacement:root+"/src/"}]},server:{fs:{strict:false}},
test:{fsModuleCache:false,maxConcurrency:4,fileParallelism:false,maxWorkers:1,testTimeout:120000,hookTimeout:60000,...(process.env.PROBE?{dir:here,include:process.env.PROBE.split(",").map(n=>here+n+".probe.test.ts")}:{})}}
