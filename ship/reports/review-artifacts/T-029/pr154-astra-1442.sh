# Run from projects/yaarian/services/backend. At repo root first archive
# origin/agent/T-029-s2b1-warmup projects/yaarian/services/backend under
# data/astra154 and link data/astra154/projects/yaarian/node_modules to head's node_modules.
NODE_ENV=test node --import tsx --input-type=module <<'EOF'
import {isolatedDatabase} from '../../../../data/astra154/projects/yaarian/services/backend/src/test-db.ts';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const suite=await isolatedDatabase();
const c=await suite.pool.connect();
const q=async sql=>(await c.query(sql)).rows;
try{
const sql=f=>fs.readFileSync('migrations/'+f,'utf8');
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT x,x,'2026-12-16',true FROM unnest(array['alice','bobby','carol']) x;
INSERT INTO friendships(id,account_a,account_b,since,warmed_up_at) VALUES ('f1','alice','bobby',now(),now()),('f2','alice','carol',now(),now());
INSERT INTO consents VALUES ('f1','alice'),('f1','bobby'),('f2','alice');
UPDATE consent_owners SET write_stamp=CASE WHEN account_id='alice' THEN 3 ELSE 5 END`);
await q('BEGIN');const node=()=>q("select pg_relation_filenode('consent_owners') as n");
const before=await node();
await q(sql('021_pair_notice.sql'));
assert.deepEqual(before,await node());
console.log(await q('select * from pair_notice order by friendship_id'));
console.log(await q("select relation::regclass, mode from pg_locks where pid=pg_backend_pid() and relation in ('friendships'::regclass,'consent_owners'::regclass)"));
}finally{await q('ROLLBACK');c.release();await suite.close()}
EOF
