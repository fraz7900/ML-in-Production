import fs from 'node:fs'
const base='../../../../data/srv3-s/'
const fault=process.env.FAULT
const extra=process.env.EXTRA
export default {
 test:{fsModuleCache:false,maxWorkers:1,testTimeout:15000,hookTimeout:15000},
 plugins:[{name:'review',enforce:'pre',transform(src,id){
 if(extra && id.endsWith('/'+extra+'.test.ts')){
 const probe=fs.readFileSync(base+extra+'.txt','utf8')
 return src.replace('/*REVIEW*/','')+'\n'+probe
 }
 if(fault){
 const [file,a,b]=JSON.parse(fs.readFileSync(base+'faults.json'))[fault]
 if(id.endsWith('/'+file+'.ts')){
 if(!src.includes(a))throw Error('No target')
 return 'import {appendFileSync as reviewMark} from "node:fs";reviewMark("../../../../data/srv3-s/loaded.log","'+fault+'\\n");\n'+src.replace(a,b)
 }
 }
 }}]
}
