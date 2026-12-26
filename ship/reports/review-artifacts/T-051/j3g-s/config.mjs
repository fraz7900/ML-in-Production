import fs from 'node:fs'
const {name,file,a,b}=JSON.parse(process.env.CASE)
const proof='../../../../data/j3g-S/loaded.log'
export default {test:{fsModuleCache:false,maxWorkers:1,testTimeout:15000,hookTimeout:15000},
plugins:[{name:'review',enforce:'pre',transform(src,id){
 if(!id.endsWith('/'+file))return
 if(src.split(a).length!==2)throw Error('target missing or ambiguous '+name)
 return 'import {appendFileSync as markLoaded} from "node:fs";markLoaded("'+proof+'","'+name+'\\n");\n'+src.replace(a,()=>b)
}}]}
