import * as old from './old.mts';
import * as base from './base.mts';
import * as head from '../../projects/yaarian/services/backend/src/lock-sites.ts';
import {readdirSync, readFileSync} from 'node:fs';
function compare(){
const src='projects/yaarian/services/backend/src/';
const real=new Map(readdirSync(src,{recursive:true,encoding:'utf8'}).filter(f=>f.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f)).map(f=>[f,readFileSync(src+f,'utf8')]));
const versions=[old,base,head];
const violations=(m,s)=>m.s0Violations(s).filter(v=>v.rule.startsWith('S0-12'));
for(const m of versions)console.log('production',violations(m,real),m.s0Violations(real).length,[...real].flatMap(([f,s])=>m.scanSource(f,s)).length);
const first="UPDATE calls SET state = 'ended' WHERE id = $1", second="UPDATE calls SET state = 'expired' WHERE id = $2 AND state = 'ringing'";
const check=(s,f='rooms/media.ts',q='`')=>{
 const map=new Map([[f,'async function update(db) { await db.query('+q+s+q+'); }']]);
 console.log(versions.map(m=>violations(m,map).length).join(''),q,JSON.stringify(s));
};
const c='calls/routes.ts';
const two='WITH a AS ('+first+') '+second;
check(two,c);
check(two.replaceAll("'","\\'"),c,"'");
check('${x ? "'+first+'" : "'+second+'"} RETURNING *',c);
check("WITH a AS ("+first.replace(' WHERE',", end_kind = $$it's$$ WHERE")+") SELECT * FROM calls WHERE state = 'accepted'",c);
for(const v of ["$$)$$","')'","$x$)$x$","$x${)}$x$","$$[)]$$","$$})$$","$tag$)$tag$","'a$$' || ')' || '$$b'","$a$it's$a$","'x'","'UPDATE calls SET'","$$${n}$$"])check("UPDATE calls SET room_sid = NULLIF(room_sid, "+v+"), state = 'ended' WHERE id = $1");
for(let n=1;n<=5;n++){
 const comment='-- old room '+'\\'.repeat(n)+'\n';
 check(comment+first);check(comment+"INSERT INTO calls SELECT * FROM pending_calls");check("UPDATE calls SET room_sid = NULL "+comment+" , state = 'ended' WHERE id = $1");check(first+" "+comment+" AND state = 'ringing'",c);
}
check("UPDATE ONLY public.calls AS x SET room_sid = NULL,\\tstate = 'ended' WHERE id = $1");
check("UPDATE calls SET room_sid = CASE WHEN state = 'ended' THEN NULL ELSE room_sid END");
check("WITH a AS ("+first+") SELECT id FROM calls WHERE state = 'accepted'",c);
check("WITH a AS ("+first.replace('$1','$${n}')+") SELECT * FROM calls WHERE id=$${m} AND state='accepted'",c);
check("WITH a AS ("+first.replace('$1',"'$$$'")+") SELECT * FROM calls WHERE id='$$' AND state='accepted'",c);
check("WITH a AS ("+first+" AND room_sid <> '$$') SELECT * FROM calls WHERE room_sid <> '$$' AND state='accepted'",c);
}
compare()
