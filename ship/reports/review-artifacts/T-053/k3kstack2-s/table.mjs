import faults,{own} from "./plants.mjs"
import filters from "./focus.mjs"
import {readFileSync as read,writeFileSync as write,existsSync} from "node:fs"
const file=s=>new URL(s,import.meta.url)
const marks=read(file("marks.txt"),"utf8").trim().split("\n")
const rows=[]
for(const [i,name] of Object.keys(faults).entries()){
 const f=file(name+".log")
 if(!existsSync(f))continue
 const log=read(f,"utf8")
 const loaded=marks.includes("LOADED "+name)&&(name.startsWith("main-")||log.includes("LOADED "+name))
 const tests=log.match(/^ +Tests +.*$/m)?.[0].trim()??"missing"
 const first=log.split("\n").find(r=>r.includes(" × "))?.split(" > ").at(-1)??""
 const result=!loaded?"UNPROVEN":first?"RED":tests.includes("passed")?"GREEN":"CHECK"
 rows.push([i,name,name in own?"own":"old",result,tests,first||filters[i]])
}
write(file("mutations.tsv"),"index\tname\tset\tresult\ttests\tfirst failing case or filter\n"+rows.map(r=>r.join("\t")).join("\n")+"\n")
console.log(rows.length, rows.filter(r=>r[3]!=="RED").map(r=>r.slice(1,4)))
