import {resolve} from 'node:path'
const b=process.cwd()
export default {root:resolve(b,"../../../../data/t052-s6b2r2-a"),resolve:{alias:{"@erase":resolve(b,"src/safety/erase"),"@backend":resolve(b,"src")}},test:{fileParallelism:false,projects:[{extends:true,test:{name:"plain",globals:true,include:["*.check.ts"],testTimeout:600000,hookTimeout:60000}},{extends:true,test:{name:"young",globals:true,env:{LIVE:"1",HELD:"young",SEED:"9527"},include:["*-worlds.check.ts"],testTimeout:600000,hookTimeout:60000}}]}}
