import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {s0Violations as head} from '../../projects/yaarian/services/backend/src/lock-sites.ts';
const file='projects/yaarian/services/backend/src/lock-sites.ts';
writeFileSync('data/j3g-S/base.mts',execFileSync('git',['show','27c2e354:'+file]));
const {s0Violations:base}=await import('./base.mts');
for(const t of ['invitations','account_erasures']){
 for(const [f,sql] of [
 ['friends','DELETE FROM -- expire old codes\n'+t+' WHERE false'],
 ['friends','DELETE FROM -- expire old codes\\n'+t+' WHERE false'],
 ['friends','UPDATE ONLY '+t+' SET x=1'],
 ['friends','UPDATE /*x*/ public.'+t+' SET x=1'],
 ['staff/read','-- clear old rows\nUPDATE '+t+' SET sign_in_hash=NULL'],
 ['auth/small-clean','INSERT INTO '+t+' SELECT * FROM backup'],
 ['auth/small-clean','UPDATE '+t+" SET sign_in_hash=NULL WHERE 'FOR UPDATE SKIP LOCKED' IS NOT NULL"],
 ['auth/small-clean','SELECT * FROM '+t+' FOR UPDATE SKIP LOCKED; DELETE FROM '+t],
 ['auth/small-clean','UPDATE '+t+' SET sign_in_hash=NULL'],
 ['friends','DELETE FROM '+t.slice(0,4)+'\\\n'+t.slice(4)]]){
 const src=new Map([[f+'.ts','await db.query(`'+sql+'`);']]);
 const count=scan=>scan(src).filter(v=>v.rule.includes(t)).length
 console.log(JSON.stringify({f,sql,base:count(base),head:count(head)}))
 }
}
