import fs from "node:fs"
for(const n of ["base","holds","small","overflow","pairs","timing","more","drop"]){
let code=fs.readFileSync("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/f6r-s/"+n+".mts","utf8").replaceAll("f6rs_test","f6ds_test").replaceAll("data/f6r-s/","data/f6d-s/")
if(n==="overflow")code=code.replace("UNNEST","AS ended").replace('args[0].length','args.slice(0,-1)')
fs.writeFileSync("data/f6d-s/"+n+".mts",code)
}
