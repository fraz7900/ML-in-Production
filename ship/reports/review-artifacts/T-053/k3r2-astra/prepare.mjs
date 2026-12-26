import {readFileSync as read, writeFileSync as write} from 'node:fs';
const dir="/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/";
for(const file of ["astra-a5/a5.test.ts","astra-a5/run.mjs","k3d-opus-r1/kit.ts","k3d-opus-r1/flood.probe.test.ts","k3d-opus-r1/vitest.config.mjs"]){
 let s=read(dir+file,"utf8").replaceAll(/yaarian_(astra_a5|k3dopus)_test/g,"yaarian_k3r2s_test").replaceAll("data/astra-a5","data/k3r2s");
 if(file.endsWith("run.mjs"))s=s.slice(0,s.indexOf("  if(!process.argv"))+ `  const [name,...args]=process.argv.slice(2);
  if(args[0]==="suite")run(name,backend,["--testTimeout=15000","--hookTimeout=30000","src/staff/","src/lock-sites",...args.slice(1)]);
  else run(name,".",["--config","data/k3r2s/vitest.config.mjs",...args]);
`+s.slice(s.indexOf(" }finally{"));
 if(file.endsWith("config.mjs"))s=s.replace("faults-k3d","faults").replace("maxWorkers: 2","maxWorkers: 1").replace('"stale"', '"a5","own","stale"');
 write("data/k3r2s/"+file.split("/")[1].replace("a5.test","a5.probe.test"),s);
}
