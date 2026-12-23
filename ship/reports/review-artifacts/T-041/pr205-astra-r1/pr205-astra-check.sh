#!/bin/bash
set -eu
root=$PWD
b=$PWD/projects/yaarian/services/backend
d=$(mktemp -d "$root/data/astra205.XXXXXXXX")
echo "$d"
cp -R "$b"/{src,migrations,package.json,test-fixtures} "$d/"
ln -s "$root/projects/yaarian/node_modules" "$d/node_modules"
cd "$d"
export YAARIAN_DB_TESTS=1
runone() { node_modules/.bin/vitest run --maxWorkers=1 --no-cache "$@"; }
for test in one-live-call talk-schema lock-sites.one-live-call; do runone "src/$test.test.ts" || runone "src/$test.test.ts"; done
sed -n '1,68p;209,232p;311,333p' src/one-live-call.test.ts > src/astra.test.ts
cat >>src/astra.test.ts <<'TS'
it("Astra rings, accept, end, and sweep", async()=>{
  const [a,b,c,d]=await s.users(4);
  const ab=await s.callEnabled(a,b), bc=await s.callEnabled(b,c), cd=await s.callEnabled(c,d);
  const r=s.role("main"), v=s.role("other");
  const both=await Promise.all([post(r,a,ab),post(v,b,ab)]);
  expect(both.map(x=>x.statusCode).sort()).toEqual([201,409]);
  expect(both.find(x=>x.statusCode===409).json()).toEqual({error:"conflict"});
  const call=both.find(x=>x.statusCode===201).json();
  const [accept,ring]=await Promise.all([act(r,call.callee===a.accountId?a:b,call.id,"accept"),post(v,c,bc)]);
  expect([accept.statusCode,ring.statusCode]).toEqual([200,409]);
  const other=(await post(v,c,cd)).json();
  const self=await post(r,b,bc);
  expect(self.json()).toEqual({error:"conflict"});
  await suite.pool.query("UPDATE calls SET created_at=now()-interval '2 min',ring_expires_at=now()-interval '1 min' WHERE id=$1",[other.id]);
  const [end,again]=await Promise.all([act(r,a,call.id,"end"),post(v,b,bc),expireRingingCalls({pool:suite.pool,config:suite.config,delivery:{event(){},standard(){},voip(){}},media} as never)]);
  expect(end.statusCode).toBe(200); expect([201,409]).toContain(again.statusCode);
  if(again.statusCode===409)expect((await post(v,b,bc)).statusCode).toBe(201);
  expect((await suite.pool.query("select id from calls where state in ('ringing','accepted') and friendship_id=any($1)",[[ab,bc,cd]])).rowCount).toBe(1);
});
it("Astra application check alone",async()=>{
  const [a,b,c]=await s.users(3);
  const ab=await s.callEnabled(a,b), bc=await s.callEnabled(b,c);
  await suite.pool.query("ALTER TABLE calls DROP CONSTRAINT calls_one_live_per_person");
  const r=s.role("route");
  const client=await s.role("writer").pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO calls(id,friendship_id,caller,callee,created_at,ring_expires_at) VALUES($1,$2,$3,$4,now(),now()+interval '1 min')",[makeId("call"),ab,a.accountId,b.accountId]);
    const second=await post(r,b,bc);
    await client.query("COMMIT");
    console.log("No exclusion, overlapping creates",second.statusCode);
    expect(second.statusCode).toBe(201);
    expect((await suite.pool.query("select id from calls where state in ('ringing','accepted') and $1 in (caller,callee)",[b.accountId])).rowCount).toBe(2);
  } finally {await client.query("ROLLBACK"); client.release()}
});
});
it("Astra timed upgrade",async()=>{
 const s=await before027();
 try {
  await s.pool.query(`INSERT INTO accounts(id,handle,declared_adult,terms_version)
    SELECT 'a'||i,'h'||i,true,'2026-12-01' FROM generate_series(10000,19999)i;
    INSERT INTO friendships(id,account_a,account_b,since)
    SELECT 'f'||i,'a'||i,'a'||(i+5000),now() FROM generate_series(10000,14999)i WHERE ('a'||i) COLLATE "C" < ('a'||(i+5000)) COLLATE "C";
    INSERT INTO calls(id,friendship_id,caller,callee,created_at,ring_expires_at)
    SELECT 'c'||id,id,account_a,account_b,now(),now()+interval '1 min' FROM friendships`);
  const sql=await readFile(new URL("../migrations/"+MIGRATION,import.meta.url),"utf8");
  const client=await s.pool.connect();
  try{
    await client.query("BEGIN");await client.query("LOCK TABLE calls IN ACCESS EXCLUSIVE MODE");
    const t=performance.now();
    await client.query(sql);await client.query("COMMIT");
    console.log("locked ms",Math.round(performance.now()-t),"rows",(await client.query("select count(*) from calls")).rows);
    await client.query("BEGIN");await expect(client.query(sql)).rejects.toMatchObject({code:expect.stringMatching(/^(42710|42P07)$/)});
  }finally{await client.query("ROLLBACK");client.release()}
 } finally{await s.close()}
},30000);
TS
runone src/astra.test.ts || runone src/astra.test.ts
