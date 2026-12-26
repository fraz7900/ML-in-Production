import {readFileSync} from 'node:fs'
const [name,file,num,from,to]=JSON.parse(process.env.PLANT)
const line=readFileSync(new URL('../../projects/yaarian/packages/shared/src/'+file+'.ts',import.meta.url),'utf8').split('\n')[num-1]
const change=from?line.replace(from,()=>to):to
if(name!='control' && change===line)throw Error('no fault '+name)
export default {cacheDir:new URL('./vitest-'+name,import.meta.url).pathname,
plugins:[{name:'plant',enforce:'pre',transform(code,id){
 if(!id.endsWith('/src/'+file+'.ts'))return
 const lines=code.split('\n')
 if(lines[num-1]!==line) throw Error('wrong source')
 lines[num-1]=change
 return {code:lines.join('\n')+'\nimport {appendFileSync as loaded} from "node:fs";loaded('+JSON.stringify(new URL('./executed.log',import.meta.url).pathname)+','+JSON.stringify(name+'\n')+');',map:null}
}}],
test:{include:['src/bio.test.ts','src/contracts.test.ts'],maxWorkers:1,fsModuleCache:false,reporters:['dot']}}
