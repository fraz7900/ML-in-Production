import fs from "node:fs"
const base="/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/k3kstack2-s/"
process.chdir("data/k3l-s")
for(const dir of ["own","s","c","c2"]) fs.mkdirSync(dir,{recursive:true})
for(const f of ["extra.probe.test.ts","own/redraw.probe.test.ts","own/final.probe.test.ts","state.probe.test.ts","s/kit.ts","c/kit.ts","c2/kit.ts","replay.mjs","vitest.config.mjs","focus.mjs","faults.mjs","plants.mjs"])fs.writeFileSync(f,fs.readFileSync(base+f,"utf8").replaceAll("yaarian_k3rs_","yaarian_k3ls_"))
for(const n of [53,55])fs.writeFileSync("t0"+n+".json",JSON.stringify({head:"db08f5f1a3592a8e8bf1f9a997ad06f90aace91b",summary:"Replay in progress",verdict:"pending",findings:[],previous:[]},null,2))
