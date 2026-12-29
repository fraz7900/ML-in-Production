import {appendFileSync,readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {injected} from "./fault-list.mjs"
import {FAULTS} from "./opus.mjs"
import {own} from "./extra.mjs"
import {checks,wire} from "./checks.mjs"
const marks=fileURLToPath(new URL("./marks.log",import.meta.url))
const e="src/safety/erase/"
const testFile=name=>e+name+".test.ts"
const hold={hashLate:["../..//auth/small-clean"], profileLate:["profile-step"],savedBar:["profile-step"],goBack:["f6b","f7-clock"],7:["call-step"],8:["loop-all","friend-request-end"],11:["ended","profile-step"],12:["ended"],13:["line","f7-clock"],decline:["friend-request-end"],promote:["friend-request-end"],slow:["f7-story"]}
const groups={
  receipt:"hash hashLate",seedHash:"hash", backing:"hashLate profileLate savedBar goBack",
  opener:"split 20 end batch alias chatEarly chatLate reqEarly reqLate 9",
  suspended:"2 3 4 5 6 10 21 profileEarly profileLate promote decline 19",
  bar:"1 18 savedBar savedControl",
  held:"room",
  live:"hidden visible line",
  code:"profileOnly hash expiry codeEarly codeLate hashEarly hashLate",
  old:"7 8 11 12 13 decline promote",
  seeds:"18004 46203 777 90483",
  seed:"go temporary endings evidence 17 16 room slow slowControl report reportControl goBack",
  worlds:"ids 14 15 bio",
  check:"unit",
  f7:"slow"
}
const group=process.env.PLAN
function project(name){
 const label=group+"-"+name
 const file=group==="worlds"?"s7-worlds":["seedHash","seed","seeds","code","live"].includes(group)?"s7-model":"s7-cases"
 const include=["backing","old","f7"].includes(group)?hold[name].map(k=>k.includes("small-clean")?"src/auth/small-clean.test.ts":k==="friend-request-end"?"src/friend-request-end.test.ts":testFile(k)):[testFile(file)]
 const plan=group==="seeds"?[["src/safety/erase/s7-model.test.ts","process.env.S7_SEED ? [Number(process.env.S7_SEED)]","true ? ["+name+"]"],...(name==="18004"?wire:[])]:
   group==="check"?[[testFile(file),"const MESSAGES =",checks+"\nconst MESSAGES ="]]:
   own[name]??FAULTS[name]??[["src/"+injected[name][0],...injected[name].slice(1)]]
 if(["10","4","21"].includes(name))plan.push([e+"queue.ts","try { result = await queue.step(item.id); } catch { turns.failed(); }","try { result = await queue.step(item.id); } catch (ex) { s7Proof(ex.code+' '+ex.constraint); turns.failed(); }"])
 for(const [target,from] of plan)if(readFileSync(target,"utf8").split(from).length!==2)throw Error("match "+label+" "+target+" "+from)
 const plugin={name:"delta-"+label,enforce:"pre",transform(code,id){
    let changed=false
    for(const [target,from,to] of plan){
      if(!id.split("?")[0].endsWith("/services/backend/"+target))continue
      if(code.split(from).length!==2)throw Error("anchor "+label)
      code=code.replace(from,()=>to)
      changed=true
    }
    if(changed) return {code:code+'\nimport {appendFileSync as proofWrite} from "node:fs";\nfunction s7Proof(what){proofWrite('+JSON.stringify(marks)+','+JSON.stringify(label+' ')+'+what+"\\n")}\ns7Proof("loaded '+id.split("/src/").pop()+'")\n',map:null}
 }}
 return {root:process.cwd(),plugins:[plugin],test:{dir:"src",name:label,include:include.map(k=>k.slice(4)),testTimeout:15000,hookTimeout:15000}}
}
export default {root:process.cwd(),test:{projects:groups[group].split(" ").map(project)}}
