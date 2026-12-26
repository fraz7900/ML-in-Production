import {readFileSync} from 'node:fs'
import config from './suite.mjs'
const dir=new URL('.',import.meta.url).pathname
const [name,number,original,replacement,witness]=JSON.parse(process.env.FAULT)
const old=readFileSync(dir+'old.ts','utf8')
const src=readFileSync(dir+'../../projects/yaarian/packages/shared/src/bio.ts','utf8')
const lines=src.split('\n')
if(name==='old'){
 lines.splice(99,15,old.slice(old.indexOf('function ipV6'),old.indexOf('const ipAddress')))
}else if(name!=='control'){
 const line=lines[number-1]
 if(line.split(original).length!==2)throw Error(name+' wrong match: '+line)
 lines[number-1]=line.replace(original,()=>replacement)
 if(line===lines[number-1])throw Error('unchanged')
}
const code=lines.join('\n')+'\nimport {appendFileSync as mark} from "node:fs";mark('+JSON.stringify(dir+'executed.log')+',JSON.stringify(['+JSON.stringify(name)+',bioProblem('+JSON.stringify(witness)+')])+"\\n");'
config.plugins=[{name:'plant',enforce:'pre',transform(text,id){
 if(!id.endsWith('/packages/shared/src/bio.ts'))return
 if(text!==src)throw Error('source differs')
 return {code,map:null}
}}]
export default config
