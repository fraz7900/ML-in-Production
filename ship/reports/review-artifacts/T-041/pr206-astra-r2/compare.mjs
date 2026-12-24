import {execFileSync} from 'node:child_process'
import {stripTypeScriptTypes} from 'node:module'
const file='projects/yaarian/services/backend/src/lock-sites.ts'
async function load(ref) {
  const ts=execFileSync('git',['show',ref+':'+file],{encoding:'utf8'})
  return (await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(ts)).toString('base64'))).s0Violations
}
const scans=await Promise.all(['3849048e','aa65f224'].map(load))
const samples=[
  ['calls',String.raw`'WITH a AS (UPDATE calls SET state = \'ended\' WHERE id = $1) UPDATE calls SET state = \'expired\' WHERE id = $2 AND state = \'ringing\''`],
  ['calls',`"WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1) UPDATE calls SET state = 'expired' WHERE id = $2 AND state = 'ringing'"`],
  ['rooms',`"UPDATE calls SET room_sid = NULLIF(room_sid, $$)$$), state = 'ended' WHERE id = $1"`],
  ['rooms',`"UPDATE calls SET room_sid = NULLIF(room_sid, ')'), state = 'ended' WHERE id = $1"`],
  ['rooms',"`-- old room \\\\\nUPDATE calls SET state = 'ended' WHERE id = $1`"],
  ['rooms',"`-- old room \\\\\nINSERT INTO calls SELECT * FROM pending_calls`"],
  ['rooms',`"UPDATE ONLY public.calls AS c SET room_sid = NULL,\\t state = 'ended' WHERE c.id = $1"`],
  ['rooms',`"UPDATE calls SET room_sid = CASE WHEN state = 'ended' THEN NULL END WHERE id = $1"`],
  ['calls',`"WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1) SELECT 1 FROM calls WHERE state = 'accepted'"`]
]
for(const [dir,lit] of samples){
  const source='async function run(db) { await db.query('+lit+'); }'
  const files=new Map([[dir+'/routes.ts',source]])
  console.log(scans.map(scan=>scan(files).filter(v=>v.rule.startsWith('S0-12')).length),JSON.stringify(source))
}
