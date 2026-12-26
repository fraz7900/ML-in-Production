import {FAULTS} from '../contract-r5-author/fault-list.mjs'
const name=process.env.FAULT
export default {cacheDir:new URL('./old-'+name,import.meta.url).pathname,
plugins:[{name:'plant',enforce:'pre',transform(code,id){
 const [file,from,to]=FAULTS[name]
 if(!id.endsWith('/src/'+file))return
 if(code.split(from).length!==2)throw Error('not unique')
 return {code:code.replace(from,()=>to)+'\nimport {appendFileSync as loaded} from "node:fs";loaded('+JSON.stringify(new URL('./old-executed.log',import.meta.url).pathname)+','+JSON.stringify(name+'\n')+');',map:null}
}}],
test:{include:['src/bio.test.ts','src/contracts.test.ts'],maxWorkers:1,fsModuleCache:false,reporters:['dot']}}
