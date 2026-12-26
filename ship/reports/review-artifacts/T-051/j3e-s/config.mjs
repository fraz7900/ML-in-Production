import fs from 'node:fs'
const base='../../../../data/j3e-s/'
const fault=process.env.FAULT
const early='app.addHook("preClose", async () => { void closeRevocations(); });'
const faults={
 late:['delivery',early,'app.addHook("onClose", async () => closeRevocations());'],
 none:['delivery','revocationsClosing ??= revocations.close()','revocationsClosing ??= Promise.resolve()'],
 mark:['delivery',early,''],
 cut:['app','for (const socket of upgraded) socket.destroy();',''],
 blocking:['delivery',early,'app.addHook("preClose", async () => closeRevocations());'],
 noawait:['app','await closeRevocations();',''],
 nohook:['app','upgraded.add(socket);','socket.destroy();'],
 stall:['app','await notice.close();','await new Promise(r=>setTimeout(r,2100)); await notice.close();'],
 delay:['delivery','await revocations.listen();','await new Promise(r=>setTimeout(r,5100)); await revocations.listen();'],
 second:['auth/revocations','if (this.also) await','if (false) await'],
 double:['delivery','revocationsClosing ??= revocations.close()','revocations.close()'],
 timer:['app','socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());',''],
 override:['app','options.upgradeLimitMs ?? UPGRADE_LIMIT_MS','UPGRADE_LIMIT_MS']
}
export default {
 test:{fsModuleCache:false,maxWorkers:1,testTimeout:15000,hookTimeout:15000},
 plugins:[{name:'review',enforce:'pre',transform(src,id){
 if(!fault && id.endsWith('/upgrade.test.ts'))return src+'\n'+fs.readFileSync(base+'upgrade.txt','utf8')
 if(fault){
 const [file,a,b]=faults[fault]
 if(id.endsWith('/src/'+file+'.ts')){
 if(!src.includes(a))throw Error('No target')
 let result=src.replace(a,b)
 if(fault==='late')result=result.replace('return closeRevocations;', 'return async()=>{};')
 return 'import {appendFileSync as reviewMark} from "node:fs";reviewMark("../../../../data/j3e-s/loaded.log","'+fault+'\\n");\n'+result
 }
 }
 }}]
}
