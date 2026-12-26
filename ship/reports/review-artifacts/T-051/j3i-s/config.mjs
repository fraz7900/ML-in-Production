import fs from "node:fs"
const {name,file,a,b,proof}=JSON.parse(process.env.CASE)
export default {test:{fsModuleCache:false,maxWorkers:1,testTimeout:15000,hookTimeout:15000},plugins:[{
  name:"review",enforce:"pre",transform(src,id){
   if(!id.endsWith('/src/'+file+'.ts'))return
   if(src.split(a).length!==2)throw Error('ambiguous '+name)
   return 'import {appendFileSync as proofOfLoad} from "node:fs";proofOfLoad('+JSON.stringify(proof)+',"'+name+'\\n");\n'+src.replace(a,()=>b)
  }
}]}
