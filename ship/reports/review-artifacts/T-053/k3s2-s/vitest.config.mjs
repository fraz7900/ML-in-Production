import {execFileSync} from 'node:child_process'
const here=new URL(".",import.meta.url).pathname
const root=new URL("../../projects/yaarian/services/backend",import.meta.url).pathname
const name=process.env.MUTANT
const faults={
 olderAlso:['read','b.lock_seq > a.lock_seq','b.lock_seq <> a.lock_seq'],
 repeatBio:['decisions','if (fresh.answer !== "shown") return `What was true','if (fresh.answer !== "shown") return `What was true then could not be read. Look again before doing anything. What was true'],
 dropAfterEmpty:['menu','if (!handle) return EMPTY_NOTICE;', 'if (!handle) {state.sticky = ""; return EMPTY_NOTICE;}']
}
const plant={name:"review",enforce:"pre",
 resolveId(s,i){if(i?.startsWith(here)&&!s.match(/^(\.|\/|@src\/|node:)/))return this.resolve(s,root+"/src/app.ts",{skipSelf:true})},
 transform(c,id){
 if(!name || !id.startsWith(root+"/src/staff/"))return
 const file=id.split("/").at(-1)
 if(name==="base"){
  if(!["menu.ts","decisions.ts","read.ts"].includes(file))return
  c=execFileSync("git",["show","964d5afd8f69f2d0c2f48efc17614e93af018846:projects/yaarian/services/backend/src/staff/"+file],{encoding:"utf8"})
 }else{
  const [part,from,to]=faults[name]
  if(file!==part+".ts")return
  if(c.split(from).length!==2)throw Error("missing "+name)
  c=c.replace(from,to)
 }
 const mark="LOADED "+name+" "+file
 return 'import {appendFileSync as markLoaded} from "node:fs"; markLoaded('+JSON.stringify(here+"marks.txt")+','+JSON.stringify(mark+"\n")+');console.error('+JSON.stringify(mark)+');\n'+c
 }}
export default  {root,cacheDir:here+'cache',plugins:[plant],resolve:{alias:[{find:/^@src\//,replacement:root+"/src/"}]},server:{fs:{strict:false}},
test:{fsModuleCache:false,maxConcurrency:1,fileParallelism:false,maxWorkers:1,testTimeout:120000,hookTimeout:60000,...(process.env.PROBE?{dir:here,include:process.env.PROBE.split(",").map(n=>here+n+".probe.test.ts")}:{})}}

