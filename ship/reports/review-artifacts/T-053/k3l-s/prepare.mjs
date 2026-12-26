import fs from "node:fs"
process.chdir("data/k3l-s")
const read=f=>fs.readFileSync(f,"utf8")
const write=(f,s)=>fs.writeFileSync(f,s)
write("vitest.config.mjs",read("vitest.config.mjs").replace("import filters from \"./focus.mjs\"","import extra from './new.mjs'").replace("import faults from","import old from").replace("const here=", "const faults={...old,...extra}; const here=").replace("...(name?{testNamePattern:new RegExp(filters[Object.keys(faults).indexOf(name)])}:{}),",""))
write("batch.mjs",read("replay.mjs").replace("const [label,probe,...args]=process.argv.slice(2); test(label,probe,args,env.MUTANT)",`
const groups=[
 [["leakAfterReply","prints the code"],["wrongExpiry","shows and stores"],["plainOnlySticky","keeps the plain"],["denyLive","391:"],["noNow","391:"]],
 [["staleFlag","failed re-read"],["dropDone","failed re-read"],["storedShort","shows and stores"],["duplicate","prints the code"],["wrongLive","391:.*living"]],
 [["wrongKind","714:","k3k-repro"],["earlyCode","742:"],["rawRepeat","742:"]]
]
for(const [name,pattern,file="k3l-fresh"] of groups[Number(process.argv[2])])test(name,"",["src/staff/"+file,"-t",pattern],name)`))
write("own/route.probe.test.ts",read("own/final.probe.test.ts").split('it("695')[0]+read("routes.txt"))
write("own/pause.probe.test.ts",read("own/final.probe.test.ts").split('it("695')[0].replace("../c2/kit","../s/kit")+read("pause.txt"))
