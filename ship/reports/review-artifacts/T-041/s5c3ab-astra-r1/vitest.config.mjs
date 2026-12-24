import {readFileSync} from 'node:fs';
const path=import.meta.dirname;
export default {test:{globals:true,include:['data/t041-s5c3ab-astra-r1/*.test.ts','projects/yaarian/services/backend/src/*.test.ts']},
plugins:[{name:'review',enforce:'pre',transform(code,id){
if(id.endsWith('/rooms/occupancy.ts')){
 if(process.env.BASE) code=readFileSync(path+'/before.ts','utf8');
 if(process.env.SIM)for(const mod of ['../calls/routes.js','../delivery.js','../db.js'])code=code.replace('"'+mod+'"','"'+path+'/stubs.ts"');
}
if(process.env.FAULT && id.endsWith('/'+process.env.FAULT)){
 const a=process.env.FROM,b=process.env.TO;
 if(code.split(a).length!==2)throw Error('fault mismatch');
 console.log('changed',id,a,b);code=code.replace(a,()=>b);
}
return code;
}}]}
