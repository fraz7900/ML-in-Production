// Run with node --import tsx <script> from the built scratch projects/yaarian.
// Extract the base shared src directory as baseline/src for a differential run.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
const local = path => import(pathToFileURL(path));
const head = await local('packages/shared/dist/index.js');
const { readConfig } = await local('services/backend/src/config.ts');
const claims = { room: 'call_'+'c'.repeat(22), identity: 'cp_'+'p'.repeat(22),
  name: 'chai_lover', canPublishAudio: true, canPublishVideo: false, canPublishData: false };
const inputs = [...Array.from({length:702}, (_,i)=>i-100),1.5,0.99,59.99,60.01,NaN,Infinity,-Infinity,
  Number.MAX_SAFE_INTEGER,Number.MIN_SAFE_INTEGER,Number.MIN_VALUE,-0,'1','60','600','', 'NaN',' 60 ',
  '1e1',null,true,false,undefined,[],[1],{},60n,new Number(60)];
function check(label, mod, limit) {
  assert.equal(mod.ROOM_TOKEN_TTL_SECONDS, limit);
  const accepted = [];
  for(const ttlSeconds of inputs) {
    const data = { ...claims, ttlSeconds };
    const out = mod.RoomParticipantClaims.safeParse(data);
    assert.equal(out.success, Number.isInteger(ttlSeconds) && ttlSeconds>=1 && ttlSeconds<=limit, String(ttlSeconds));
    if(out.success) { assert.deepEqual(out.data,data); accepted.push(ttlSeconds); }
    else assert(out.error.issues.some(e=>e.path[0]==='ttlSeconds'));
  }
  assert.deepEqual(accepted,Array.from({length:limit},(_,i)=>i+1));
  console.log(label,inputs.length,'probes passed, accepted only integers 1 through',limit);
}
if(existsSync('baseline/src/index.ts')) check('113d480', await local('baseline/src/index.ts'), 600);
check('head',head,60);
for(const n of [-1,0,1,2,30,59,60,61,600,1.5,NaN]) {
  const parse = () => readConfig({ NODE_ENV:'test', LIVEKIT_TOKEN_TTL_SECONDS:String(n) }).LIVEKIT_TOKEN_TTL_SECONDS;
  if(Number.isInteger(n)&&n>=1&&n<=60) assert.equal(parse(),n);
  else assert.throws(parse);
}
assert.equal(readConfig({NODE_ENV:'test'}).LIVEKIT_TOKEN_TTL_SECONDS,60);
console.log('Backend config boundary and default checks passed');
