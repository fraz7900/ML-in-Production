import {admin} from './base.mts'
const p=admin()
try{await p.query("CREATE DATABASE yaarian_f6ds_test")}finally{await p.end()}
for(const n of ['overflow','small','holds','pairs','timing','more']){
 console.log('probe',n)
 try{await import('./'+n+'.mts')}catch(e){console.error(e)}
}
