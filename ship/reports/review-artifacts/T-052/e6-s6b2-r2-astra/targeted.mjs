// One Vite project per mutation. Select intact tests by source location, using it.only.
import {readFileSync} from "node:fs"
const cases=[]
function add(name,test,target,needle,replace,focus){
 const file="src/safety/erase/"+test+".test.ts"
 const path="src/"+(target.includes("/")?target.slice(3):"safety/erase/"+target)+".ts"
 const old=readFileSync(path,"utf8")
 const changed=old.replace(needle,()=>replace)
 if(old===changed)throw Error(name+" replacement")
 const original=readFileSync(file,"utf8")
 const idx=original.indexOf(focus)
 if(idx===-1)throw Error(name+" selector")
 const loc=original.lastIndexOf("\n  it",idx)
 if(loc===-1) throw Error(name+" location")
 const selected=original.slice(0,loc+5)+".only"+original.slice(loc+5)
 console.log("selected",name,selected.split("\n").find(x=>x.includes("it.only")))
 cases.push({test:{name,include:[file],allowOnly:true,testTimeout:60000,hookTimeout:30000},plugins:[{
 name:"fault-"+name,enforce:"pre",transform(src,id){
 if(id.endsWith("/"+path))return (file===path?changed.slice(0,loc+5)+".only"+changed.slice(loc+5):changed)+"\nconsole.log('MUTATION LOADED "+name+"')\n"
 if(id.endsWith("/"+file))return selected
 }}]})
}
const report=(name,a,b,f)=>add(name,"report","report",a,b,f)
const moved="what the line has not passed yet",clock="counts in dry-run to where",young="a young room cleanup",day="names the day on which"
const reportSource=readFileSync("src/safety/erase/report.ts","utf8")
const rest=reportSource.slice(reportSource.indexOf("  const consentPairs ="),reportSource.indexOf("  if (!row.line)"))
report("b1",rest,rest.replaceAll(", COUNTED_TO)",")").replace("waitingCallsSql(COUNTED_TO)","waitingCallsSql()"),moved)
report("invert59","NOT (${callReadySql})","(${callReadySql})","counts a call as waiting")
report("heldZero","held=${row.held}","held=0",young)
add("checkScoped","f6d","report",'dueForChatEraseSql("f")','dueForChatEraseSql("f").replace("48 hours","39 hours")',"750: check")
const current=cases.at(-1).plugins[0]
const transform=current.transform
current.transform=(src,id)=>{
 const result=transform(src,id)
 if(!id.endsWith("/f6d.test.ts"))return result
 return result.replaceAll('checkOut.join("\\n")','checkOut[0]')
}
export default {test:{projects:cases}}
