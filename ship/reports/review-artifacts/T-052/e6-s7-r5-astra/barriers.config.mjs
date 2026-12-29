import {readFileSync} from "node:fs"
export default {plugins:[{name:"gates",enforce:"pre",transform(code,id){
 if(!id.endsWith("/src/safety/erase/s7-cases.test.ts"))return
 process.stderr.write("LOADED controlled connection barriers\n")
 return {code:readFileSync("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/t052-s7r5-a/barriers.txt","utf8")+'\nfunction proof(d){process.stderr.write("PROOF barriers "+JSON.stringify(d)+"\\n")}\n',map:null}
}}],test:{fsModuleCache:false,testTimeout:30000}}
