import {readFileSync as read,writeFileSync as write} from "node:fs"
const src="/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/k3stack-"
for(const [seat,files] of Object.entries({s:["s/kit.ts","c/kit.ts","c/hold.probe.test.ts","c/resume.probe.test.ts","ack.probe.test.ts","fresh.probe.test.ts","faults.mjs","vitest.config.mjs","replay.mjs"],o:["own/truth.probe.test.ts","own/tty.probe.test.ts","own/races.probe.test.ts","r2/kit.ts","c2/kit.ts","own/faults.mjs"]})){
for(const file of files){
let body=read(src+seat+"/"+file,"utf8").replaceAll(/yaarian_k3s[so](_O)?/g,"yaarian_k3rs")
if(file.includes("tmux")||body.includes("tmux"))body=body.replace('"yaarian_k3rs",','socket,').replace("const tmux =", 'const socket="yaarian_k3rs_"+process.pid+"_"+Date.now();const tmux =').replace("afterEach(() =>", "afterEach(async () =>").replace("/* it is gone */ } });","/* it is gone */ } await delay(250); });")
if(file==="replay.mjs")body=body.replace('test("replay","fresh,ack,c/hold,c/resume")','const [label,probe,...args]=process.argv.slice(2); test(label,probe,args,env.MUTANT)')
write(new URL(file,import.meta.url),body)
}}
for(const n of [53,55])write(new URL('t0'+n+'.json',import.meta.url),JSON.stringify({summary:"In progress at 90322c23",verdict:null,findings:[],previous:[]}))
